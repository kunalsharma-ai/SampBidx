/**
 * Analytics & Business Intelligence: what every figure means.
 *
 * One record is one bid with its BID- number, however often it was revised, reopened or quoted. Each set below answers one question
 * ("which bids were won in these dates?") and is used for the figure, for its chart and for the list behind both, so they always agree.
 * Amounts keep their currency. A total over several currencies exists only as a conversion with the organisation's own exchange rates.
 */
import Decimal from "decimal.js";
import { fxConvert, type FxTable } from "./fx";
import { localParts, zonedTime } from "./scheduling";
import { OPEN_PROJECT_STATES, PROJECT_STATES, projectDeadline } from "./projectDesk";
import { formatMinutes } from "./tat";
import { countryByCode } from "./countries";

// ------------------------------------------------------------------ Subsections
export interface BiSection { key: string; /** Address below /analytics */ path: string; name: string; feature: string; text: string }
export const BI_SECTIONS: BiSection[] = [
  { key: "overview", path: "", name: "Executive Overview", feature: "bi_overview", text: "The whole business on one page" },
  { key: "bids", path: "bids", name: "Bid Analytics", feature: "bi_bids", text: "Volume, conversion, trends and value" },
  { key: "outcomes", path: "won-lost", name: "Lost & Won Bid Analysis", feature: "lost_analysis", text: "Why bids are won and lost" },
  { key: "vendors", path: "vendors", name: "Vendor Performance Analytics", feature: "bi_vendors", text: "Responses, reliability and ranking" },
  { key: "costing", path: "costing", name: "Costing & Profitability", feature: "bi_costing", text: "Vendor prices, quotations and margins" },
  { key: "revenue", path: "revenue", name: "Revenue & Turnover", feature: "bi_revenue", text: "From quoted to collected" },
  { key: "projects", path: "projects", name: "PM & Project Analytics", feature: "bi_projects", text: "Projects from SAMPTREK, read-only" },
  { key: "tat", path: "efficiency", name: "TAT & Operational Efficiency", feature: "bi_tat", text: "Where the time goes" },
  { key: "people", path: "employees", name: "Employee Performance", feature: "bi_people", text: "People and teams, fairly compared" },
  { key: "clients", path: "clients", name: "Client & Business Analysis", feature: "bi_clients", text: "Best clients and opportunities" },
  { key: "reports", path: "reports", name: "Custom Reports & Data Export", feature: "reports", text: "Build, schedule and download" },
];
export const biSection = (key: string) => BI_SECTIONS.find((s) => s.key === key);

// ------------------------------------------------------------------ Records
export type BiState = "new" | "assignment" | "review" | "vendor" | "costing" | "approval" | "approved" | "submitted" | "hold" | "won" | "lost" | "rejected" | "cancelled";
export const BI_STATES: Record<BiState, string> = { new: "New", assignment: "Assignment", review: "Under review", vendor: "Awaiting vendor costing", costing: "Awaiting internal costing", approval: "Awaiting approval", approved: "Approved, not sent", submitted: "With the client", hold: "On hold", won: "Won", lost: "Lost", rejected: "Rejected (no bid)", cancelled: "Cancelled" };
const STATE_OF: Record<string, BiState> = { RECEIVED: "new", REGISTERED: "new", UNASSIGNED: "assignment", ASSIGNED: "assignment", INITIAL_REVIEW: "review", REQUIREMENT_ANALYSIS: "review", VENDOR_COORDINATION: "vendor", AWAITING_VENDOR: "vendor", COSTING: "costing", QUOTATION_PREP: "costing", AWAITING_APPROVAL: "approval", APPROVED: "approved", SUBMITTED: "submitted", AWAITING_CLIENT: "submitted", NEGOTIATION: "submitted", WON: "won", LOST: "lost", NO_BID: "rejected", CANCELLED: "cancelled", ON_HOLD: "hold" };
export const biState = (stage: string): BiState => STATE_OF[stage] ?? "new";
/** Work still to be done before the quotation leaves. */
export const BI_PENDING: BiState[] = ["new", "assignment", "review", "vendor", "costing", "approval", "approved", "hold"];

export interface Named { id: string; name: string }
export interface BiBid {
  id: string; rfqId: string | null; bidId: string | null; ref: string; title: string; client: Named; countries: string[]; methodologies: string[]; studyType: string | null; projectType: string | null;
  owner: Named | null; team: Named | null; managers: Named[]; state: BiState; receivedAt: Date; submittedAt: Date | null; decidedAt: Date | null; closedAt: Date | null;
  currency: string; quoted: string | null; awarded: string | null; /** Share of the quotation that is not tax, 0 to 1 */ netShare: number; cost: string | null; costCurrency: string; costSource: string | null;
  orders: { currency: string; amount: string }[]; bills: { currency: string; amount: string }[];
  tat: { result: string | null; startedAt: Date | null; deadline: Date | null; warnAt: Date | null; endedAt: Date | null };
  reason: { key: string; label: string; also: string[]; competitor: string | null } | null;
}
export interface BiRequest {
  id: string; vendor: Named; priority: number | null; bidId: string; bidRef: string; ref: string; person: Named | null; countries: string[]; methodology: string | null; sentAt: Date; answeredAt: Date | null; dueAt: Date; status: string;
  quoted: boolean; declined: boolean; currency: string | null; total: string | null; lines: { country: string; cpi: string | null; feasible: number | null; asked: number }[]; quotedAt: Date | null; closed: boolean;
}
export interface BiProject {
  id: string; ref: string; name: string; client: string | null; manager: string | null; bidId: string | null; bidRef: string | null; state: string; status: string | null; createdAt: Date; startDate: Date | null; expectedCompletion: Date | null; doneAt: Date | null; closedAt: Date | null; progress: number | null;
  currency: string | null; value: string | null; paid: string | null; outstanding: string | null;
}
export interface BiVendor { id: string; name: string; code: string; status: string; priority: number | null; quality: number | null; country: string | null }

export interface Span { from: Date | null; to: Date | null }
export const within = (d: Date | null | undefined, s: Span) => !!d && (!s.from || d >= s.from) && (!s.to || d < s.to);

// ------------------------------------------------------------------ Sets
export interface BiSet<T> { label: string; /** What is counted, in words people can check */ def: string; /** The date that decides about the period. "now" ignores the period. */ on: (r: T) => Date | null; now?: boolean; test: (r: T, now: Date) => boolean }
const bset = (label: string, def: string, on: BiSet<BiBid>["on"], test: BiSet<BiBid>["test"] = () => true, now = false): BiSet<BiBid> => ({ label, def, on, test, now });
const got = (b: BiBid) => b.receivedAt; const is = (...s: BiState[]) => (b: BiBid) => s.includes(b.state);
export const decidedOn = (b: BiBid) => b.decidedAt ?? b.closedAt;
export const BID_SETS = {
  all: bset("Bids", "Every bid you may open, whatever dates are chosen.", got, () => true, true),
  received: bset("Bids received", "Bids whose request arrived in the chosen dates. A bid counts once, whatever happens to it later.", got),
  processed: bset("Bids processed", "Bids that were finished in the chosen dates: submitted to the client, or closed without a quotation.", (b) => b.submittedAt ?? b.closedAt, (b) => !!b.submittedAt || is("rejected", "cancelled", "won", "lost")(b)),
  submitted: bset("Bids submitted", "Bids whose first quotation was sent to the client in the chosen dates. Revisions do not count again.", (b) => b.submittedAt, (b) => !!b.submittedAt),
  won: bset("Bids won", "Bids the client decided for us in the chosen dates, including partial awards and bids that became projects.", decidedOn, is("won")),
  lost: bset("Bids lost", "Bids the client decided against us in the chosen dates.", decidedOn, is("lost")),
  decided: bset("Bids decided", "Bids won or lost in the chosen dates.", decidedOn, is("won", "lost")),
  cancelled: bset("Bids cancelled", "Bids cancelled in the chosen dates.", (b) => b.closedAt, is("cancelled")),
  rejected: bset("Bids rejected", "Bids we decided not to quote (no bid) in the chosen dates.", (b) => b.closedAt, is("rejected")),
  pending: bset("Bids pending", "Bids received in the chosen dates that still have to be submitted.", got, is(...BI_PENDING)),
  with_client: bset("With the client", "Bids received in the chosen dates that were submitted and wait for the client's decision.", got, is("submitted")),
  open: bset("Open bids", "Bids received in the chosen dates without a final result: pending or with the client.", got, is(...BI_PENDING, "submitted")),
  approved: bset("Bids approved", "Bids received in the chosen dates whose quotation is approved and waits to be sent.", got, is("approved")),
  sent_of_received: bset("Submitted of those received", "Bids received in the chosen dates that have been submitted since.", got, (b) => !!b.submittedAt),
  won_of_submitted: bset("Won of those submitted", "Bids submitted in the chosen dates that were won since.", (b) => b.submittedAt, (b) => !!b.submittedAt && b.state === "won"),
  lost_of_submitted: bset("Lost of those submitted", "Bids submitted in the chosen dates that were lost since.", (b) => b.submittedAt, (b) => !!b.submittedAt && b.state === "lost"),
  undecided_of_submitted: bset("Undecided of those submitted", "Bids submitted in the chosen dates that wait for a decision.", (b) => b.submittedAt, (b) => !!b.submittedAt && !["won", "lost"].includes(b.state)),
  tat_met: bset("Within TAT", "Bids whose clock stopped in the chosen dates before their deadline.", (b) => b.tat.endedAt, (b) => b.tat.result === "MET"),
  tat_missed: bset("TAT exceeded", "Bids whose clock stopped in the chosen dates after their deadline.", (b) => b.tat.endedAt, (b) => b.tat.result === "MISSED"),
  tat_done: bset("Measured by TAT", "Bids whose clock stopped in the chosen dates. Cancelled and rejected bids are not measured.", (b) => b.tat.endedAt, (b) => ["MET", "MISSED"].includes(b.tat.result ?? "")),
  tat_overdue: bset("Overdue now", "Bids still in work whose deadline has passed at this moment.", (b) => b.tat.deadline, (b, now) => !b.tat.result && !!b.tat.deadline && b.tat.deadline < now, true),
  tat_approaching: bset("Close to the deadline", "Bids still in work that have used most of their time, but not all of it, at this moment.", (b) => b.tat.deadline, (b, now) => !b.tat.result && !!b.tat.deadline && b.tat.deadline >= now && !!b.tat.warnAt && b.tat.warnAt <= now, true),
  margin_known: bset("Won with known cost", "Won bids that have a cost sheet or an internal cost, so their profit can be estimated.", decidedOn, (b) => b.state === "won" && b.cost !== null && !!b.awarded),
  no_reason: bset("Lost without a reason", "Lost bids for which nobody has recorded a reason yet.", decidedOn, (b) => b.state === "lost" && !b.reason),
  ...Object.fromEntries((Object.keys(BI_STATES) as BiState[]).map((s) => [`state_${s}`, bset(BI_STATES[s], `Bids received in the chosen dates whose status is now: ${BI_STATES[s]}.`, got, is(s))])),
} as Record<string, BiSet<BiBid>>;

const late = (r: BiRequest) => !!r.answeredAt && r.answeredAt > r.dueAt;
const rset = (label: string, def: string, test: BiSet<BiRequest>["test"] = () => true): BiSet<BiRequest> => ({ label, def, on: (r) => r.sentAt, test });
export const REQUEST_SETS: Record<string, BiSet<BiRequest>> = {
  sent: rset("Vendor requests sent", "Requests sent to vendors in the chosen dates. One bid sent to three vendors counts as three requests, never as three bids."),
  answered: rset("Requests answered", "Requests sent in the chosen dates that the vendor answered with a costing or declined.", (r) => !!r.answeredAt),
  quoted: rset("Costings received", "Requests sent in the chosen dates for which the vendor sent a costing.", (r) => r.quoted),
  declined: rset("Requests declined", "Requests sent in the chosen dates that the vendor declined.", (r) => r.declined),
  waiting: rset("Costings awaited", "Requests sent in the chosen dates that are open and still inside the vendor's own deadline.", (r, now) => !r.answeredAt && !r.closed && r.dueAt >= now),
  unanswered: rset("Unanswered requests", "Requests sent in the chosen dates without an answer although the vendor's deadline has passed.", (r, now) => !r.answeredAt && r.dueAt < now),
  late: rset("Late answers", "Answers that came after the vendor's own deadline.", late),
  selected: rset("Costings selected", "Costings that we accepted.", (r) => r.status === "SELECTED"),
};

const DONE = ["COMPLETED", "CLOSED"]; const openProject = (p: BiProject) => (OPEN_PROJECT_STATES as string[]).includes(p.state);
const pset = (label: string, def: string, on: BiSet<BiProject>["on"], test: BiSet<BiProject>["test"] = () => true, now = false): BiSet<BiProject> => ({ label, def, on, test, now });
export const PROJECT_SETS: Record<string, BiSet<BiProject>> = {
  all: pset("Projects", "Every project you may see, whatever dates are chosen.", (p) => p.createdAt, () => true, true),
  created: pset("Projects created", "Projects that SAMPTREK created in the chosen dates.", (p) => p.createdAt),
  linked: pset("Created from bids", "Projects created in the chosen dates that belong to a bid of SampBidX.", (p) => p.createdAt, (p) => !!p.bidId),
  ongoing: pset("Ongoing projects", "Projects that are not completed, closed or cancelled at this moment.", (p) => p.createdAt, openProject, true),
  completed: pset("Completed projects", "Projects completed or closed in the chosen dates.", (p) => p.doneAt, (p) => DONE.includes(p.state)),
  closed: pset("Closed projects", "Projects with the state Closed, by their closing date.", (p) => p.closedAt ?? p.doneAt, (p) => p.state === "CLOSED"),
  overdue: pset("Overdue projects", "Open projects whose expected completion date has passed at this moment.", (p) => p.expectedCompletion, (p, now) => projectDeadline(p, now) === "overdue", true),
  soon: pset("Close to the deadline", "Open projects due within 7 days.", (p) => p.expectedCompletion, (p, now) => projectDeadline(p, now) === "soon", true),
  hold: pset("On hold", "Projects on hold at this moment.", (p) => p.createdAt, (p) => p.state === "ON_HOLD", true),
  cancelled: pset("Cancelled projects", "Projects created in the chosen dates and cancelled since.", (p) => p.createdAt, (p) => p.state === "CANCELLED"),
  done_of_created: pset("Completed of those created", "Projects created in the chosen dates that are completed or closed by now.", (p) => p.createdAt, (p) => DONE.includes(p.state)),
  paid: pset("Projects with payments", "Projects created in the chosen dates for which SAMPTREK reports money received.", (p) => p.createdAt, (p) => Number(p.paid ?? 0) > 0),
  outstanding: pset("Projects with money outstanding", "Projects created in the chosen dates for which SAMPTREK reports an amount still to be paid.", (p) => p.createdAt, (p) => Number(p.outstanding ?? 0) > 0),
};
export const VENDOR_SETS: Record<string, { label: string; def: string; test: (v: BiVendor) => boolean }> = {
  all: { label: "Vendors", def: "Every vendor in the directory that is not archived.", test: () => true }, active: { label: "Active vendors", def: "Vendors with the status Active at this moment.", test: (v) => v.status === "ACTIVE" }, inactive: { label: "Inactive vendors", def: "Vendors with any other status than Active at this moment.", test: (v) => v.status !== "ACTIVE" },
  ...Object.fromEntries([1, 2, 3, 4].map((p) => [`p${p}`, { label: `Priority ${p} vendors`, def: `Vendors with priority ${p} at this moment.`, test: (v: BiVendor) => v.priority === p }])),
};

export function inSet<T>(set: BiSet<T>, span: Span, now: Date) { return (r: T) => set.test(r, now) && (!!set.now || (!span.from && !span.to) || within(set.on(r), span)); }

// ------------------------------------------------------------------ Dimensions
const none = (label: string): [string, string][] => [["-", label]]; const many = (v: string[], label: string): [string, string][] => (v.length ? [...new Set(v)].map((x) => [x, x]) : none(label)); const lands = (v: string[]): [string, string][] => many(v, "Not set").map(([k, l]) => [k, countryByCode(k)?.name ?? l]); const one = (n: Named | null, label: string): [string, string][] => (n ? [[n.id, n.name]] : none(label));
export const STUDY_TYPES: Record<string, string> = { quantitative: "Quantitative", qualitative: "Qualitative", mixed: "Mixed-method", other: "Other industries" };
export const BID_DIMS: Record<string, { label: string; of: (b: BiBid) => [string, string][]; /** One bid can stand in several groups */ many?: boolean }> = {
  client: { label: "Client", of: (b) => [[b.client.id, b.client.name]] }, country: { label: "Country", of: (b) => lands(b.countries), many: true }, methodology: { label: "Methodology", of: (b) => many(b.methodologies, "Not set"), many: true },
  studyType: { label: "Study type", of: (b) => (b.studyType ? [[b.studyType, STUDY_TYPES[b.studyType] ?? b.studyType]] : none("Not set")) }, projectType: { label: "Project type", of: (b) => many(b.projectType ? [b.projectType] : [], "Not set") },
  owner: { label: "Bid Executive", of: (b) => one(b.owner, "Not assigned") }, manager: { label: "Bid Manager", of: (b) => (b.managers.length ? b.managers.map((m) => [m.id, m.name]) : none("No manager")), many: true }, team: { label: "Team", of: (b) => one(b.team, "No team") },
  reason: { label: "Reason", of: (b) => (b.reason ? [[b.reason.key, b.reason.label]] : none("No reason recorded")) }, competitor: { label: "Competitor", of: (b) => many(b.reason?.competitor ? [b.reason.competitor] : [], "Not known") }, state: { label: "Status", of: (b) => [[b.state, BI_STATES[b.state]]] }, currency: { label: "Currency", of: (b) => [[b.currency, b.currency]] }, bid: { label: "Bid", of: (b) => [[b.id, `${b.ref} ${b.title}`]] },
};
export const REQUEST_DIMS: Record<string, { label: string; of: (r: BiRequest) => [string, string][]; many?: boolean }> = {
  vendor: { label: "Vendor", of: (r) => [[r.vendor.id, r.vendor.name]] }, country: { label: "Country", of: (r) => lands(r.countries), many: true }, methodology: { label: "Methodology", of: (r) => many(r.methodology ? r.methodology.split(/\s*,\s*/) : [], "Not set"), many: true }, person: { label: "Sent by", of: (r) => one(r.person, "Unknown") }, priority: { label: "Priority", of: (r) => (r.priority ? [[String(r.priority), `Priority ${r.priority}`]] : none("No priority")) },
};
export const PROJECT_DIMS: Record<string, { label: string; of: (p: BiProject) => [string, string][]; many?: boolean }> = {
  client: { label: "Client", of: (p) => many(p.client ? [p.client] : [], "Not set") }, manager: { label: "Project Manager", of: (p) => many(p.manager ? [p.manager] : [], "Not set") }, state: { label: "Status", of: (p) => [[p.state, PROJECT_STATES[p.state as keyof typeof PROJECT_STATES] ?? p.state]] },
};
export function groupBy<T>(rows: T[], of: (r: T) => [string, string][]) {
  const m = new Map<string, { key: string; label: string; rows: T[] }>();
  for (const r of rows) for (const [key, label] of of(r)) { const g = m.get(key); if (g) g.rows.push(r); else m.set(key, { key, label, rows: [r] }); }
  return [...m.values()];
}

// ------------------------------------------------------------------ Time
export const GRAINS = ["day", "week", "month", "quarter", "year"] as const;
export type Grain = (typeof GRAINS)[number];
const DAY = 86400_000; const formats = new Map<string, Intl.DateTimeFormat>();
/** The calendar day of a moment in the organisation's time zone. */
export function localDay(d: Date, tz: string) { let f = formats.get(tz); if (!f) { f = new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }); formats.set(tz, f); } return f.format(d); }
const utc = (day: string) => new Date(`${day}T00:00:00Z`); const iso = (d: Date) => d.toISOString().slice(0, 10);
export function bucketOfDay(day: string, g: Grain) {
  if (g === "day") return day; if (g === "month") return day.slice(0, 7); if (g === "year") return day.slice(0, 4); if (g === "quarter") return `${day.slice(0, 4)}-Q${Math.ceil(Number(day.slice(5, 7)) / 3)}`;
  const d = utc(day); return `W${iso(new Date(+d - ((d.getUTCDay() + 6) % 7) * DAY))}`;
}
export const bucketOf = (d: Date, g: Grain, tz: string) => bucketOfDay(localDay(d, tz), g);
/** Every bucket between two days, also the empty ones, so a quiet month is visible as such. */
export function buckets(fromDay: string, toDay: string, g: Grain): string[] {
  const out: string[] = []; let d = utc(g === "day" || g === "week" ? fromDay : `${fromDay.slice(0, 7)}-01`); const end = utc(toDay);
  for (let i = 0; d <= end && i < 2000; i++) { const k = bucketOfDay(iso(d), g); if (out[out.length - 1] !== k) out.push(k); d = g === "day" ? new Date(+d + DAY) : g === "week" ? new Date(+d + 7 * DAY) : new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1)); }
  const last = bucketOfDay(toDay, g); if (toDay >= fromDay && out[out.length - 1] !== last) out.push(last); return out;
}
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export function bucketLabel(k: string, long = false) {
  if (/^\d{4}$/.test(k)) return k; if (k.includes("Q")) return `${k.slice(5)} ${long ? k.slice(0, 4) : `'${k.slice(2, 4)}`}`; if (/^\d{4}-\d{2}$/.test(k)) return `${MON[Number(k.slice(5)) - 1]} ${long ? k.slice(0, 4) : `'${k.slice(2, 4)}`}`;
  const d = k.replace("W", ""); const t = `${Number(d.slice(8))} ${MON[Number(d.slice(5, 7)) - 1]}`; return long ? `${k.startsWith("W") ? "Week of " : ""}${t} ${d.slice(0, 4)}` : t;
}
export const isBucket = (k: string) => /^(\d{4}|\d{4}-Q[1-4]|\d{4}-\d{2}|W?\d{4}-\d{2}-\d{2})$/.test(k);
export const grainOf = (k: string): Grain => (k.startsWith("W") ? "week" : k.includes("Q") ? "quarter" : k.length === 4 ? "year" : k.length === 7 ? "month" : "day");
/** Few enough points to read, enough to see a movement. */
export function autoGrain(fromDay: string, toDay: string): Grain { const n = (+utc(toDay) - +utc(fromDay)) / DAY + 1; return n <= 31 ? "day" : n <= 120 ? "week" : n <= 1100 ? "month" : n <= 3300 ? "quarter" : "year"; }
/** A finer choice than the dates allow becomes the next one that stays readable. */
export function readableGrain(g: Grain, fromDay: string, toDay: string): Grain { let i = GRAINS.indexOf(g); while (i < GRAINS.length - 1 && buckets(fromDay, toDay, GRAINS[i]).length > 120) i++; return GRAINS[i]; }
/** The span a period covers in the organisation's time zone, given its first day and the day after its last. */
export const daySpan = (from: Date | null, to: Date | null, tz: string): Span => ({ from: from ? zonedTime(iso(from), 0, 0, tz) : null, to: to ? zonedTime(iso(to), 0, 0, tz) : null });
export const localToday = (now: Date, tz: string) => new Date(`${localParts(now, tz).date}T12:00:00Z`);

// ------------------------------------------------------------------ Numbers
export const round = (n: number, d = 1) => { const f = 10 ** d; return Math.round((n + Number.EPSILON) * f) / f; };
export const percent = (part: number, whole: number) => (whole > 0 ? round((part / whole) * 100) : null);
export const average = (v: number[]) => (v.length ? v.reduce((a, b) => a + b, 0) / v.length : null);
export function median(v: number[]) { if (!v.length) return null; const s = [...v].sort((a, b) => a - b), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; }
/** Change in percent. Null when there is nothing to compare with: growth from zero has no percentage. */
export const growth = (now: number | null, before: number | null) => (now === null || before === null || before === 0 ? null : round(((now - before) / Math.abs(before)) * 100));

/** Amounts in their own currencies, and one total in the display currency from the organisation's exchange rates. */
export interface Money { total: number | null; currency: string; by: { currency: string; amount: string }[]; missing: string[] }
export class Exchange {
  readonly missing = new Set<string>();
  constructor(readonly table: FxTable, readonly currency: string) {}
  /** Null when no rate was entered. Such an amount is left out and its currency is named, never guessed. */
  to(amount: string | number | null | undefined, currency: string | null | undefined): number | null {
    if (amount === null || amount === undefined || amount === "" || !currency) return null; const v = fxConvert(amount, currency, this.currency, this.table); if (v === null) { this.missing.add(currency); return null; } return Number(v);
  }
  sum(items: { amount: string | number | null | undefined; currency: string | null | undefined }[]): Money {
    const by = new Map<string, Decimal>(); for (const i of items) if (i.amount !== null && i.amount !== undefined && i.amount !== "" && i.currency) by.set(i.currency, (by.get(i.currency) ?? new Decimal(0)).plus(i.amount));
    const missing: string[] = []; let total = new Decimal(0), any = false; for (const [c, v] of by) { const x = fxConvert(v.toString(), c, this.currency, this.table); if (x === null) { missing.push(c); this.missing.add(c); } else { total = total.plus(x); any = true; } }
    return { total: any ? Number(total.toFixed(2)) : by.size ? null : 0, currency: this.currency, by: [...by].sort((a, b) => a[0].localeCompare(b[0])).map(([currency, v]) => ({ currency, amount: v.toFixed(2) })), missing };
  }
}

// ------------------------------------------------------------------ Profit
/** Estimated gross profit of a won bid: awarded value without tax, minus the estimated direct cost. A partial award carries its share of the cost. */
export function estimatedProfit(b: BiBid, x: Exchange): { revenue: number; cost: number; profit: number; margin: number | null } | null {
  if (b.state !== "won" || b.cost === null || !b.awarded) return null; const gross = x.to(b.awarded, b.currency), full = x.to(b.cost, b.costCurrency); if (gross === null || full === null) return null;
  const q = Number(b.quoted ?? 0), share = q > 0 ? Math.min(1, Number(b.awarded) / q) : 1; const revenue = gross * b.netShare, cost = full * share, profit = revenue - cost; return { revenue, cost, profit, margin: revenue > 0 ? round((profit / revenue) * 100) : null };
}
/** Actual gross profit: only for won bids whose project is finished and for which the vendors have invoiced. */
export function actualProfit(b: BiBid, finished: boolean, x: Exchange): { revenue: number; cost: number; profit: number; margin: number | null } | null {
  if (!finished || b.state !== "won" || !b.awarded || !b.bills.length) return null; const gross = x.to(b.awarded, b.currency); const costs = b.bills.map((i) => x.to(i.amount, i.currency)); if (gross === null || costs.some((c) => c === null)) return null;
  const revenue = gross * b.netShare, cost = costs.reduce<number>((a, c) => a + c!, 0), profit = revenue - cost; return { revenue, cost, profit, margin: revenue > 0 ? round((profit / revenue) * 100) : null };
}

// ------------------------------------------------------------------ Vendor score
export const VENDOR_CRITERIA = { response: "Answers requests", punctual: "Answers before the deadline", costing: "Sends a costing", price: "Competitive price", feasibility: "Can deliver the sample", completion: "Completes its orders", success: "Is selected", quality: "Quality score" } as const;
export type VendorCriterion = keyof typeof VENDOR_CRITERIA;
export type VendorWeights = Record<VendorCriterion, number>;
export const DEFAULT_VENDOR_WEIGHTS: VendorWeights = { response: 20, punctual: 15, costing: 15, price: 15, feasibility: 10, completion: 15, success: 5, quality: 5 };
/** 0 to 100 from the criteria that have data. Null below the least number of requests: too little history to judge. */
export function vendorScore(v: Record<VendorCriterion, number | null>, w: VendorWeights, requests: number, least: number): number | null {
  if (requests < least) return null; const known = (Object.keys(VENDOR_CRITERIA) as VendorCriterion[]).filter((k) => v[k] !== null && w[k] > 0); const all = known.reduce((a, k) => a + w[k], 0); return all ? Math.round(known.reduce((a, k) => a + v[k]! * w[k], 0) / all) : null;
}

// ------------------------------------------------------------------ What a page is made of
export type BiUnit = "count" | "percent" | "money" | "minutes" | "days" | "score" | "amount" | "text";
export interface Drill { of: "bids" | "requests" | "projects" | "vendors"; set: string; dim?: string; key?: string; /** A second group, for example one methodology of one client */ dim2?: string; key2?: string; bucket?: string }
/** What an amount is, so quoted, confirmed and collected money can never be mistaken for each other. */
export const MONEY_KINDS = { quoted: "Quoted", confirmed: "Confirmed, not invoiced", lost: "Lost", estimated: "Estimated", ordered: "Ordered", actual: "Actual", collected: "Collected", outstanding: "Outstanding" } as const;
export type MoneyKind = keyof typeof MONEY_KINDS;
export interface BiKpi { key: string; label: string; value: number | null; unit: BiUnit; money?: Money; before?: number | null; /** Which direction is good */ good?: "up" | "down"; def: string; drill?: Drill; kind?: MoneyKind; note?: string; tone?: string; icon?: string }
export interface BiSeries { key: string; name: string; color: string }
export interface BiRow { key: string; label: string; title?: string; values: (number | null)[]; note?: string; drill?: (Drill | null)[] }
export interface BiChart { type: "chart"; key: string; title: string; def: string; form: "pie" | "columns" | "stacked" | "grouped" | "lines" | "area" | "bars" | "funnel"; unit: BiUnit; series: BiSeries[]; rows: BiRow[]; /** Of 12 columns */ span: number; time?: boolean; empty?: string }
export interface BiColumn { key: string; label: string; unit: BiUnit }
export interface BiTable { type: "table"; key: string; title: string; def: string; columns: BiColumn[]; rows: { key: string; cells: (string | number | null)[]; drill?: Drill; href?: string }[]; span: number; /** Rows can be put next to each other */ compare?: boolean; empty?: string }
export interface BiNotice { type: "notice"; key: string; title: string; text: string; tone: "info" | "warn"; span: number; href?: string; link?: string }
export type BiBlock = BiChart | BiTable | BiNotice;
export interface BiGroup { key: string; title: string; note?: string; kpis: BiKpi[]; blocks: BiBlock[] }
export interface BiFinding { tone: "good" | "bad" | "info"; text: string; drill?: Drill }
export interface BiPage {
  key: string; name: string; currency: string; reportingCurrency: string; currencies: string[]; ratesMissing: string[]; range: { from: string | null; to: string | null; /** First and last day in the time zone of the organisation */ first: string | null; last: string; label: string; before: string | null }; grain: Grain; top: BiKpi[]; findings: BiFinding[]; groups: BiGroup[]; /** Figures this person may not see */ hidden: string[]; extra?: Record<string, unknown>;
}
const nf = (n: number, d = 0) => n.toLocaleString("en-US", { maximumFractionDigits: d });
export function biFormat(v: number | string | null | undefined, unit: BiUnit, currency = "", short = false): string {
  if (v === null || v === undefined) return "–"; if (typeof v === "string") return v;
  if (unit === "percent") return `${nf(v, 1)}%`; if (unit === "minutes") return formatMinutes(v); if (unit === "days") return `${nf(v, 1)} d`; if (unit === "score") return nf(v); if (unit === "amount") return nf(v, 2);
  if (unit === "money") { const a = Math.abs(v); const t = !short || a < 10_000 ? nf(v, a < 100 ? 2 : 0) : a < 1e6 ? `${nf(v / 1e3, a < 1e5 ? 1 : 0)}K` : a < 1e9 ? `${nf(v / 1e6, 2)}M` : `${nf(v / 1e9, 2)}B`; return `${currency} ${t}`.trim(); }
  return short && Math.abs(v) >= 10_000 ? `${nf(v / 1e3, 1)}K` : nf(v, 1);
}
