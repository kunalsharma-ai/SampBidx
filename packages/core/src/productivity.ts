/**
 * Employee productivity, scorecards and appraisals.
 *
 * Three people can be responsible for one bid and are never mixed up:
 *  - the Business Relationship Owner, who brought the client (Revenue & Performance Hub, not touched here);
 *  - the assignment owner, who gave the bid to somebody;
 *  - the execution owners, who worked on it.
 *
 * Everything here is worked out from recorded steps and deadlines. A changed status alone never finishes a task, time that
 * somebody had to wait for others is taken out, and a score without enough cases is not shown at all.
 */
import { percent, round } from "./bi";
import { workMinutes, type TatCalendar } from "./tat";

// ------------------------------------------------------------------ Responsibilities
export const DUTIES = {
  MANAGER: { label: "Bid Manager", text: "Answers for the bid as a whole" },
  EXECUTIVE: { label: "Bid Executive", text: "Works on the bid from day to day" },
  QUOTE: { label: "Quotation preparation", text: "Prepares the prices and the quotation" },
  REVIEW: { label: "Quotation review", text: "Checks the quotation before it is approved" },
  APPROVE: { label: "Quotation approval", text: "Approves or returns the quotation" },
  SEND: { label: "Email submission", text: "Sends the quotation to the client" },
  FOLLOW_UP: { label: "Client follow-up", text: "Follows up with the client" },
  COMPLETE: { label: "Final completion", text: "Closes the bid with its result" },
  RESEARCH: { label: "Research / Project contact", text: "Answers questions about the study and the project" },
  FINANCE: { label: "Commercial / Finance contact", text: "Answers questions about prices, terms and payment" },
} as const;
export type Duty = keyof typeof DUTIES;
export const DUTY_KEYS = Object.keys(DUTIES) as Duty[];

// ------------------------------------------------------------------ Reasons for delays
export const DELAY_CAUSES = {
  CLIENT_INFO: { label: "Waiting for information from the client", external: true },
  APPROVAL: { label: "Waiting for an approval", external: true },
  VENDOR: { label: "Waiting for a vendor", external: true },
  TECHNICAL: { label: "Technical problem", external: true },
  ON_HOLD: { label: "Bid was on hold", external: true },
  LEAVE: { label: "Leave", external: true },
  WORKLOAD: { label: "Too much work at the same time", external: false },
  COMPLEXITY: { label: "More complex than expected", external: false },
  CORRECTION: { label: "Corrections were needed", external: false },
  OTHER: { label: "Another reason", external: false },
} as const;
export type DelayCause = keyof typeof DELAY_CAUSES;
/** What a person can choose. Leave and holds are read from their own records. */
export const REPORTABLE_CAUSES: DelayCause[] = ["CLIENT_INFO", "APPROVAL", "VENDOR", "TECHNICAL", "WORKLOAD", "COMPLEXITY", "CORRECTION", "OTHER"];

// ------------------------------------------------------------------ Policy (set by the Console)
export const SCORE_PARAMS = {
  completion: { label: "Task completion rate", def: "Tasks finished, divided by all tasks that were due. Tasks count by their complexity. Cancelled tasks, tasks given to somebody else and tasks that only wait for others are left out." },
  deadline: { label: "Deadline adherence", def: "Of the finished tasks with a deadline: the share finished in time. Time spent waiting for others, leave, holidays and hours outside working time are taken out first." },
  efficiency: { label: "Processing efficiency", def: "Time a bid was allowed to take, compared with the working time it took. Bids without a turnaround time are compared with the usual time of the organisation for the same complexity." },
  quotations: { label: "Quotation productivity", def: "Quotations the person prepared whose time is over: the share that reached the client." },
  followups: { label: "Follow-up discipline", def: "Follow-ups that were due: the share completed on schedule." },
  workload: { label: "Workload management", def: "Open work at the end of the dates: the share that is not overdue, counted by complexity." },
  accuracy: { label: "Accuracy", def: "Quotations decided by an approver: the share accepted without being returned or rejected. Changes the client asks for do not count." },
  ownership: { label: "Ownership", def: "Average of two shares: assigned bids started in the set time, and late tasks for which a reason was written down." },
  collaboration: { label: "Collaboration", def: "Bids of colleagues on which the person had a part: the share with recorded work of the person." },
  conversion: { label: "Bid conversion contribution", def: "Won bids among the decided bids the person worked on. The client decides, so this has the smallest weight." },
} as const;
export type ScoreParam = keyof typeof SCORE_PARAMS;
export const SCORE_KEYS = Object.keys(SCORE_PARAMS) as ScoreParam[];

export const PERF_ALERTS = {
  not_started: { label: "Assigned but not started", unit: "working hours", text: "A bid was assigned and no work on it is recorded for this long.", min: 1, max: 200 },
  due_soon: { label: "Deadline is near", unit: "working hours before", text: "A task is not finished and its deadline is this close.", min: 1, max: 80 },
  quote_slow: { label: "Quotation takes long", unit: "working hours", text: "Prices were started this long ago and the quotation is not sent for approval.", min: 1, max: 200 },
  approval_pending: { label: "Approval is pending", unit: "working hours", text: "A quotation has been waiting for a decision for this long. This is not a delay of the person who prepared it.", min: 1, max: 200 },
  ready_not_sent: { label: "Quotation ready but not sent", unit: "working hours", text: "The quotation was approved this long ago and no sending is recorded.", min: 1, max: 200 },
  followup_overdue: { label: "Client follow-up overdue", unit: "working hours", text: "A follow-up is past its time by this long.", min: 1, max: 200 },
  inactive: { label: "No activity on a bid", unit: "working hours", text: "Nobody recorded any work on an open bid for this long. Bids on hold or waiting for others are left out.", min: 4, max: 500 },
  reassigned: { label: "Reassigned repeatedly", unit: "times", text: "An open bid was given to another person this often.", min: 2, max: 20 },
  unexplained: { label: "Overdue without a reason", unit: "working hours", text: "A bid is late by this long through nobody else, and no reason is written down.", min: 1, max: 200 },
} as const;
export type PerfAlert = keyof typeof PERF_ALERTS;
export const PERF_ALERT_KEYS = Object.keys(PERF_ALERTS) as PerfAlert[];
export interface PerfAlertRule { on: boolean; after: number; person: boolean; managers: boolean; supers: boolean }

export interface ProductivityPolicy {
  /** Together 100 */ weights: Record<ScoreParam, number>;
  /** The value in percent that earns all points of a parameter */ full: Record<ScoreParam, number>;
  /** Cases a parameter needs before it counts */ minCases: number;
  /** Parameters needed for an overall score */ minParams: number;
  /** Working hours in which a new bid should be started */ startHours: number;
  /** Extra points for each further country, method and vendor, and each round of revision. A plain bid has 1 point. */
  complexity: { countries: number; methods: number; vendors: number; rounds: number; max: number };
  show: { /** Employees see their overall score */ ownScore: boolean; /** Managers see the order by score */ ranking: boolean; /** Bid Managers see single people, not only the team */ managerPeople: boolean };
  /** Reports that are kept by themselves when a period is over */ keep: Record<ScorePeriod, boolean>;
  selfEvaluation: boolean;
  /** Super Admins may set the alert limits of their organisation */ ownAlerts: boolean;
  alerts: Record<PerfAlert, PerfAlertRule>;
}
const rule = (after: number, person: boolean, managers: boolean, supers = false, on = true): PerfAlertRule => ({ on, after, person, managers, supers });
export const DEFAULT_PRODUCTIVITY: ProductivityPolicy = {
  weights: { completion: 20, deadline: 20, efficiency: 12, quotations: 10, followups: 10, workload: 8, accuracy: 10, ownership: 5, collaboration: 3, conversion: 2 },
  full: { completion: 100, deadline: 100, efficiency: 100, quotations: 100, followups: 100, workload: 100, accuracy: 100, ownership: 100, collaboration: 100, conversion: 40 },
  minCases: 3, minParams: 3, startHours: 4, complexity: { countries: 0.1, methods: 0.25, vendors: 0.1, rounds: 0.15, max: 4 },
  show: { ownScore: true, ranking: true, managerPeople: true }, keep: { WEEK: false, MONTH: true, QUARTER: true, HALF: true, YEAR: true }, selfEvaluation: true, ownAlerts: true,
  // Deadlines and follow-ups already have reminders of their own (TAT Management, Follow-Up Center), so these two only appear in the list.
  alerts: { not_started: rule(4, true, true), due_soon: rule(2, false, false), quote_slow: rule(8, true, true), approval_pending: rule(4, false, true), ready_not_sent: rule(2, true, true), followup_overdue: rule(4, false, false), inactive: rule(24, true, true), reassigned: rule(3, false, true), unexplained: rule(2, true, true) },
};
export const POLICY_LIMITS = { minCases: [1, 50], minParams: [1, 10], startHours: [1, 80], bonus: [0, 2], max: [1, 10] } as const;
type Partly<T> = { [K in keyof T]?: T[K] extends object ? Partly<T[K]> : T[K] };
/** A stored policy with every gap filled. `base` is the rule for all organisations, `raw` the changes for one. */
export function productivityPolicy(raw: unknown, base: ProductivityPolicy = DEFAULT_PRODUCTIVITY): ProductivityPolicy {
  const r = (raw && typeof raw === "object" ? raw : {}) as Partly<ProductivityPolicy>;
  const num = (v: unknown, lo: number, hi: number, d: number) => (typeof v === "number" && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d);
  const yes = (v: unknown, d: boolean) => (typeof v === "boolean" ? v : d);
  const each = <K extends string, V>(keys: readonly K[], f: (k: K) => V) => Object.fromEntries(keys.map((k) => [k, f(k)])) as Record<K, V>;
  const L = POLICY_LIMITS; const weights = each(SCORE_KEYS, (k) => num(r.weights?.[k], 0, 100, base.weights[k]));
  return {
    // Weights that do not add up are never used: the rule below them applies.
    weights: weightsProblem(weights) ? base.weights : weights, full: each(SCORE_KEYS, (k) => num(r.full?.[k], 1, 100, base.full[k])),
    minCases: Math.round(num(r.minCases, ...L.minCases, base.minCases)), minParams: Math.round(num(r.minParams, ...L.minParams, base.minParams)), startHours: num(r.startHours, ...L.startHours, base.startHours),
    complexity: { ...each(["countries", "methods", "vendors", "rounds"] as const, (k) => num(r.complexity?.[k], ...L.bonus, base.complexity[k])), max: num(r.complexity?.max, ...L.max, base.complexity.max) },
    show: each(["ownScore", "ranking", "managerPeople"] as const, (k) => yes(r.show?.[k], base.show[k])), keep: each(SCORE_PERIOD_KEYS, (k) => yes(r.keep?.[k], base.keep[k])),
    selfEvaluation: yes(r.selfEvaluation, base.selfEvaluation), ownAlerts: yes(r.ownAlerts, base.ownAlerts),
    alerts: each(PERF_ALERT_KEYS, (k) => { const a = r.alerts?.[k], d = base.alerts[k]; return { on: yes(a?.on, d.on), after: Math.round(num(a?.after, PERF_ALERTS[k].min, PERF_ALERTS[k].max, d.after)), person: yes(a?.person, d.person), managers: yes(a?.managers, d.managers), supers: yes(a?.supers, d.supers) }; }),
  };
}
export function weightsProblem(w: Record<ScoreParam, number>): string | null {
  const l = SCORE_KEYS.map((k) => w[k]); if (l.some((v) => !(v >= 0))) return "Weights cannot be below zero"; if (l.filter((v) => v > 0).length < 3) return "Use at least three parameters, so that no single figure decides";
  if (l.some((v) => v > 50)) return "One parameter can weigh at most 50%"; const sum = round(l.reduce((a, b) => a + b, 0), 2); return sum === 100 ? null : `The weights add up to ${sum}%, not 100%`;
}

// ------------------------------------------------------------------ Periods
export const SCORE_PERIODS = { WEEK: "Week", MONTH: "Month", QUARTER: "Quarter", HALF: "Half-year", YEAR: "Financial year" } as const;
export type ScorePeriod = keyof typeof SCORE_PERIODS;
export const SCORE_PERIOD_KEYS = Object.keys(SCORE_PERIODS) as ScorePeriod[];
const iso = (y: number, m: number, d: number) => new Date(Date.UTC(y, m, d, 12)).toISOString().slice(0, 10);
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
/** The week, month, quarter, half-year or financial year in which a day lies. `fyStart` is the first month of the financial year, 1 to 12. */
export function scorePeriod(kind: ScorePeriod, day: string, fyStart = 4): { kind: ScorePeriod; first: string; last: string; label: string } {
  const y = +day.slice(0, 4), m = +day.slice(5, 7) - 1, d = +day.slice(8, 10);
  if (kind === "WEEK") { const w = (new Date(Date.UTC(y, m, d, 12)).getUTCDay() + 6) % 7; const first = iso(y, m, d - w); return { kind, first, last: iso(y, m, d - w + 6), label: `Week from ${first}` }; }
  const len = { MONTH: 1, QUARTER: 3, HALF: 6, YEAR: 12 }[kind]; const since = (m - (fyStart - 1) + 12) % 12, back = since % len, n = Math.floor(since / len) + 1;
  const first = iso(y, m - back, 1), last = iso(y, m - back + len, 0); const fy = m - since < 0 ? y - 1 : y; const year = fyStart === 1 ? `${fy}` : `${fy}/${String(fy + 1).slice(2)}`;
  return { kind, first, last, label: kind === "MONTH" ? `${MONTHS[+first.slice(5, 7) - 1]} ${first.slice(0, 4)}` : kind === "QUARTER" ? `Q${n} ${year}` : kind === "HALF" ? `H${n} ${year}` : `Financial year ${year}` };
}
export const periodBefore = (kind: ScorePeriod, first: string, fyStart = 4) => scorePeriod(kind, iso(+first.slice(0, 4), +first.slice(5, 7) - 1, +first.slice(8, 10) - 1), fyStart);

// ------------------------------------------------------------------ Complexity
export interface BidSize { countries: number; methods: number; vendors: number; /** Revisions after the first quotation */ rounds: number }
/** How much work a bid is, from what is recorded about it. A plain bid with one country has 1 point. */
export function complexityOf(s: BidSize, c: ProductivityPolicy["complexity"]): number {
  const more = (n: number, first: number) => Math.max(0, n - first); return round(Math.min(c.max, 1 + more(s.countries, 1) * c.countries + more(s.methods, 1) * c.methods + s.vendors * c.vendors + s.rounds * c.rounds), 2);
}

// ------------------------------------------------------------------ Tasks and fair time
export interface Wait { from: Date; /** Null: still going on */ to: Date | null; cause: DelayCause }
export interface PerfTask {
  id: string; kind: "BID" | "DUTY" | "FOLLOW_UP"; uid: string; dealId: string | null; duty: Duty | null; assignedAt: Date; dueAt: Date | null;
  /** First recorded work of this person on it */ startedAt: Date | null;
  /** Finished by a recorded step: sent to the client, decided, completed. Never by a status alone. */ doneAt: Date | null;
  /** Given to somebody else before it was finished */ endedAt: Date | null;
  /** Cancelled, or closed without a recorded sending */ droppedAt: Date | null;
  points: number; /** Working minutes the organisation allows, when set */ allowed: number | null; blocks: Wait[]; /** A reason for the delay is written down */ explained: boolean;
}
const at = (d: Date | null) => (d ? +d : Infinity);
/** Joins periods that overlap, so an hour on leave while waiting for a vendor is one hour. */
export function joinBlocks(blocks: Wait[], from: Date, to: Date): [number, number][] {
  const l = blocks.map((b): [number, number] => [Math.max(+b.from, +from), Math.min(at(b.to), +to)]).filter(([a, b]) => b > a).sort((a, b) => a[0] - b[0]); const out: [number, number][] = [];
  for (const [a, b] of l) { const last = out.at(-1); if (last && a <= last[1]) last[1] = Math.max(last[1], b); else out.push([a, b]); } return out;
}
export const workTime = (from: Date, to: Date, cal: TatCalendar) => workMinutes(from, to, cal);
/** Working minutes in which the person had to wait or was on leave. */
export const blockedTime = (blocks: Wait[], from: Date, to: Date, cal: TatCalendar) => joinBlocks(blocks, from, to).reduce((n, [a, b]) => n + workTime(new Date(a), new Date(b), cal), 0);
export type Delay = "NONE" | /** Late, but only because of others or leave */ "EXTERNAL" | "OWN";
export interface Judged { state: "OPEN" | "DONE" | "MOVED" | "DROPPED"; delay: Delay; /** Working minutes late after waiting was taken out */ lateMinutes: number; /** Working minutes from assignment to the end, without waiting */ netMinutes: number; blockedMinutes: number }
/** What a task was at a moment. A later change never alters an earlier period. */
export function judge(t: PerfTask, asOf: Date, cal: TatCalendar): Judged {
  const done = t.doneAt && t.doneAt <= asOf ? t.doneAt : null, moved = t.endedAt && t.endedAt <= asOf ? t.endedAt : null, dropped = t.droppedAt && t.droppedAt <= asOf ? t.droppedAt : null;
  const state = done ? "DONE" : moved ? "MOVED" : dropped ? "DROPPED" : "OPEN", end = done ?? moved ?? dropped ?? asOf;
  const blockedMinutes = blockedTime(t.blocks, t.assignedAt, end, cal), netMinutes = Math.max(0, workTime(t.assignedAt, end, cal) - blockedMinutes);
  if (!t.dueAt || end <= t.dueAt) return { state, delay: "NONE", lateMinutes: 0, netMinutes, blockedMinutes };
  const over = workTime(t.dueAt, end, cal), lateMinutes = Math.max(0, over - blockedMinutes);
  // Late outside working hours only is not late.
  return { state, delay: lateMinutes > 1 ? "OWN" : over > 1 ? "EXTERNAL" : "NONE", lateMinutes: lateMinutes > 1 ? lateMinutes : 0, netMinutes, blockedMinutes };
}

// ------------------------------------------------------------------ Figures of one person
export interface QuoteFact { dealId: string; uid: string; at: Date; /** Sent for approval */ readyAt: Date | null; approvedAt: Date | null; sentAt: Date | null; dueAt: Date | null; droppedAt: Date | null }
export interface DecisionFact { dealId: string; /** Who asked for the approval */ uid: string; at: Date; accepted: boolean }
export interface ResultFact { dealId: string; won: boolean; at: Date; /** Everybody with recorded work on it */ people: string[] }
export interface PartFact { dealId: string; uid: string; from: Date; /** First recorded work */ workedAt: Date | null }
export interface PersonFacts { tasks: PerfTask[]; quotes: QuoteFact[]; decisions: DecisionFact[]; results: ResultFact[]; parts: PartFact[]; /** Finished bids on which nobody else did a part of the execution */ alone: Set<string>; /** Bids the client got a quotation for */ sent: Set<string> }
export interface PerfSpan { from: Date; to: Date; asOf: Date }

export interface PerfFigures {
  assigned: number; inProgress: number; notStarted: number; completed: number; submitted: number; pending: number; overdue: number; reassigned: number; cancelled: number; won: number; lost: number;
  tasksAssigned: number; tasksDone: number; tasksPending: number; tasksOverdue: number; tasksOnTime: number; tasksLate: number; lateExternal: number;
  quotesPrepared: number; quotesSubmitted: number; followupsDone: number; followupsMissed: number; corrections: number; alone: number; together: number; helped: number;
  /** Working minutes, waiting taken out */ taskMinutes: number | null; bidMinutes: number | null; quoteMinutes: number | null; responseMinutes: number | null;
  /** Complexity points of open work and of finished bids */ openPoints: number; donePoints: number;
}
export const PERF_FIGURES: Record<keyof PerfFigures, { label: string; def: string; unit: "count" | "minutes" | "score"; good?: "up" | "down" }> = {
  assigned: { label: "Bids assigned", unit: "count", def: "Different bids given to the person in these dates." },
  inProgress: { label: "In progress", unit: "count", def: "Open bids with recorded work of the person, at the end of the dates." },
  notStarted: { label: "Not started", unit: "count", def: "Open bids without any recorded work of the person, at the end of the dates.", good: "down" },
  completed: { label: "Bids completed", unit: "count", def: "Bids finished by the person in these dates: the quotation was sent to the client, or the decision not to quote was recorded. A changed status alone does not count.", good: "up" },
  submitted: { label: "Submitted to clients", unit: "count", def: "Bids of the person whose first quotation was sent in these dates, with a recorded submission or an e-mail the mail server accepted.", good: "up" },
  pending: { label: "Bids pending", unit: "count", def: "Bids with the person that were not finished at the end of the dates." },
  overdue: { label: "Bids overdue", unit: "count", def: "Pending bids past their deadline, after waiting for others and leave were taken out.", good: "down" },
  reassigned: { label: "Given to others", unit: "count", def: "Bids that were moved from the person to somebody else before they were finished." },
  cancelled: { label: "Cancelled", unit: "count", def: "Bids of the person that were cancelled or closed without a recorded sending. They never lower a score." },
  won: { label: "Won", unit: "count", def: "Bids of the person the client decided for us in these dates.", good: "up" }, lost: { label: "Lost", unit: "count", def: "Bids of the person the client decided against us in these dates." },
  tasksAssigned: { label: "Tasks assigned", unit: "count", def: "Assigned bids, responsibilities on bids and planned follow-ups given to the person in these dates." },
  tasksDone: { label: "Tasks completed", unit: "count", def: "Tasks finished in these dates.", good: "up" }, tasksPending: { label: "Tasks pending", unit: "count", def: "Tasks not finished at the end of the dates." },
  tasksOverdue: { label: "Tasks overdue", unit: "count", def: "Pending tasks past their deadline, after waiting for others and leave were taken out.", good: "down" },
  tasksOnTime: { label: "Completed in time", unit: "count", def: "Finished tasks with a deadline that were in time.", good: "up" }, tasksLate: { label: "Completed late", unit: "count", def: "Finished tasks that were late through the person's own part.", good: "down" },
  lateExternal: { label: "Late because of others", unit: "count", def: "Finished or open tasks past their deadline only because of the client, a vendor, an approval, a hold or leave. They count as in time." },
  quotesPrepared: { label: "Quotations prepared", unit: "count", def: "Bids whose first prices the person entered in these dates.", good: "up" }, quotesSubmitted: { label: "Quotations submitted", unit: "count", def: "Quotations prepared by the person that were sent to the client in these dates.", good: "up" },
  followupsDone: { label: "Follow-ups completed", unit: "count", def: "Planned follow-ups completed in these dates.", good: "up" }, followupsMissed: { label: "Follow-ups missed or overdue", unit: "count", def: "Follow-ups due in these dates that were completed late or are still open past their time.", good: "down" },
  corrections: { label: "Corrections required", unit: "count", def: "Quotations of the person that an approver returned or rejected in these dates.", good: "down" },
  alone: { label: "Completed independently", unit: "count", def: "Completed bids on which nobody else prepared, sent or changed anything. Approvals by a manager do not count as help." }, together: { label: "Completed as a team", unit: "count", def: "Completed bids on which colleagues did a part of the work." },
  helped: { label: "Bids of colleagues supported", unit: "count", def: "Bids of colleagues with recorded work of the person in these dates.", good: "up" },
  taskMinutes: { label: "Average task time", unit: "minutes", def: "Working time from assignment to completion of a task, without waiting for others and leave.", good: "down" }, bidMinutes: { label: "Average processing time", unit: "minutes", def: "Working time from assignment to completion of a bid, without waiting for others and leave.", good: "down" },
  quoteMinutes: { label: "Average quotation preparation", unit: "minutes", def: "Working time from the first prices to the request for approval.", good: "down" }, responseMinutes: { label: "Average response time", unit: "minutes", def: "Working time from the assignment of a bid to the first recorded work on it.", good: "down" },
  openPoints: { label: "Open workload", unit: "score", def: "Complexity points of all open bids. A plain bid has 1 point." }, donePoints: { label: "Completed complexity", unit: "score", def: "Complexity points of the bids completed in these dates.", good: "up" },
};
export interface ParamScore { key: ScoreParam; /** In percent, null without enough cases */ value: number | null; cases: number; full: number; /** 0 to 100 */ points: number | null; weight: number; /** Weight used after parameters without enough cases gave theirs to the others */ used: number; /** Part of the overall score */ gives: number }
export interface Scorecard { overall: number | null; /** Why there is no overall score */ why: string | null; params: ParamScore[]; /** Average complexity of the bids behind it */ complexity: number | null }

const avg = (l: number[]) => (l.length ? l.reduce((a, b) => a + b, 0) / l.length : null);
const sum = (l: number[]) => l.reduce((a, b) => a + b, 0);
const uniq = (l: (string | null)[]) => new Set(l.filter((x) => x !== null)).size;
/** Net minutes a complexity point usually takes, for bids without a time of their own. Needs five bids of at least two people. */
export function usualPace(tasks: PerfTask[], span: PerfSpan, cal: TatCalendar): number | null {
  const l = tasks.filter((t) => t.kind === "BID" && t.doneAt && t.doneAt >= span.from && t.doneAt < span.to); if (l.length < 5 || uniq(l.map((t) => t.uid)) < 2) return null;
  const m = l.map((t) => judge(t, span.asOf, cal).netMinutes / t.points).sort((a, b) => a - b); return m[Math.floor(m.length / 2)] || null;
}
/** Everything about one person in one period. */
export function performanceOf(f: PersonFacts, uid: string, span: PerfSpan, p: ProductivityPolicy, cal: TatCalendar, pace: number | null): { figures: PerfFigures; score: Scorecard } {
  const inside = (d: Date | null | undefined): d is Date => !!d && d >= span.from && d < span.to && d <= span.asOf;
  const all = f.tasks.filter((t) => t.assignedAt <= span.asOf && t.assignedAt < span.to).map((t) => ({ t, j: judge(t, span.asOf, cal) })); type J = (typeof all)[number];
  const bids = all.filter((x) => x.t.kind === "BID"), fus = all.filter((x) => x.t.kind === "FOLLOW_UP"); const n = (l: J[]) => uniq(l.map((x) => (x.t.kind === "BID" ? x.t.dealId : x.t.id)));
  const open = all.filter((x) => x.j.state === "OPEN"), done = all.filter((x) => x.j.state === "DONE" && inside(x.t.doneAt)); const openBids = bids.filter((x) => x.j.state === "OPEN"), doneBids = done.filter((x) => x.t.kind === "BID"), late = (x: J) => x.j.delay === "OWN";
  const sent = f.quotes.filter((q) => q.uid === uid && inside(q.sentAt)), prepared = f.quotes.filter((q) => q.uid === uid && inside(q.at)); const mine = new Set(bids.map((x) => x.t.dealId)); const kept = new Set(bids.filter((x) => x.j.state !== "MOVED").map((x) => x.t.dealId));
  const results = f.results.filter((r) => inside(r.at)), own = results.filter((r) => kept.has(r.dealId)); const decisions = f.decisions.filter((d) => d.uid === uid && inside(d.at));
  // Due in the period or before it and not finished until then; finished early counts as well.
  const due = all.filter((x) => (x.j.state === "OPEN" || x.j.state === "DONE") && !(x.t.doneAt && x.t.doneAt < span.from) && ((x.t.dueAt && x.t.dueAt <= span.asOf) || x.j.state === "DONE"));
  const timely = (x: J) => x.j.state === "DONE" && x.j.delay !== "OWN"; const counted = due.filter((x) => x.j.state === "DONE" || late(x)); const w = (l: J[]) => sum(l.map((x) => x.t.points));
  const dated = done.filter((x) => x.t.dueAt); const isDue = new Set(due), fuDue = fus.filter((x) => isDue.has(x) && (x.j.state === "DONE" || late(x)));
  const given = bids.filter((x) => inside(x.t.assignedAt)); const startAt = (t: PerfTask) => t.startedAt ?? t.doneAt; const wait = (x: J, end: Date) => Math.max(0, workTime(x.t.assignedAt, end, cal) - blockedTime(x.t.blocks, x.t.assignedAt, end, cal));
  const started = given.filter((x) => startAt(x.t) && startAt(x.t)! <= span.asOf); const quick = given.filter((x) => { const s = startAt(x.t); return !!s && s <= span.asOf && wait(x, s) <= p.startHours * 60; });
  // A bid that came in a moment ago is not judged yet.
  const isQuick = new Set(quick), judgedStart = given.filter((x) => isQuick.has(x) || (x.j.state !== "MOVED" && x.j.state !== "DROPPED" && wait(x, startAt(x.t) && startAt(x.t)! <= span.asOf ? startAt(x.t)! : span.asOf) > p.startHours * 60));
  const lateOnes = counted.filter((x) => late(x)); const parts = f.parts.filter((x) => x.uid === uid && !mine.has(x.dealId) && x.from < span.to), fresh = parts.filter((x) => inside(x.workedAt) || (inside(x.from) && (!x.workedAt || +x.workedAt > +span.asOf)));
  const excused = new Set(openBids.filter((x) => x.j.delay === "EXTERNAL").map((x) => x.t.dealId)), quoteTimes = f.quotes.filter((q) => q.uid === uid && inside(q.readyAt) && q.readyAt! >= q.at).map((q) => workTime(q.at, q.readyAt!, cal)); const over = prepared.filter((q) => (q.sentAt && q.sentAt <= span.asOf) || (!(q.droppedAt && q.droppedAt <= span.asOf) && q.dueAt && q.dueAt <= span.asOf && !excused.has(q.dealId)));

  const figures: PerfFigures = {
    assigned: n(given), inProgress: n(openBids.filter((x) => x.t.startedAt && x.t.startedAt <= span.asOf)), notStarted: n(openBids.filter((x) => !x.t.startedAt || x.t.startedAt > span.asOf)), completed: n(doneBids), submitted: n(doneBids.filter((x) => f.sent.has(x.t.dealId as string))),
    pending: n(openBids), overdue: n(openBids.filter(late)), reassigned: n(bids.filter((x) => x.j.state === "MOVED" && inside(x.t.endedAt))), cancelled: n(bids.filter((x) => x.j.state === "DROPPED" && inside(x.t.droppedAt))), won: own.filter((r) => r.won).length, lost: own.filter((r) => !r.won).length,
    tasksAssigned: n(all.filter((x) => inside(x.t.assignedAt))), tasksDone: n(done), tasksPending: n(open), tasksOverdue: n(open.filter(late)), tasksOnTime: n(dated.filter(timely)), tasksLate: n(dated.filter(late)), lateExternal: n([...done, ...open].filter((x) => x.j.delay === "EXTERNAL")),
    quotesPrepared: uniq(prepared.map((q) => q.dealId)), quotesSubmitted: uniq(sent.map((q) => q.dealId)), followupsDone: n(done.filter((x) => x.t.kind === "FOLLOW_UP")), followupsMissed: n(fuDue.filter(late)), corrections: decisions.filter((d) => !d.accepted).length,
    alone: uniq(doneBids.filter((x) => f.alone.has(x.t.dealId as string)).map((x) => x.t.dealId)), together: uniq(doneBids.filter((x) => !f.alone.has(x.t.dealId as string)).map((x) => x.t.dealId)), helped: uniq(parts.filter((x) => inside(x.workedAt)).map((x) => x.dealId)),
    taskMinutes: avg(done.map((x) => x.j.netMinutes)), bidMinutes: avg(doneBids.map((x) => x.j.netMinutes)), quoteMinutes: avg(quoteTimes), responseMinutes: avg(started.map((x) => wait(x, startAt(x.t)!))), openPoints: round(w(openBids), 1), donePoints: round(w(doneBids), 1),
  };

  const rate = (good: number, of: number) => (of > 0 ? percent(good, of) : null); const paced = doneBids.map((x) => ({ x, may: x.t.allowed ?? (pace ? pace * x.t.points : null) })).filter((y) => y.may !== null);
  const decided = results.filter((r) => r.people.includes(uid) || kept.has(r.dealId)); const shares = [judgedStart.length ? percent(quick.length, judgedStart.length) : null, lateOnes.length ? percent(lateOnes.filter((x) => x.t.explained).length, lateOnes.length) : null].filter((x): x is number => x !== null);
  const raw: Record<ScoreParam, [number | null, number]> = {
    completion: [rate(w(counted.filter((x) => x.j.state === "DONE")), w(counted)), counted.length], deadline: [rate(w(dated.filter(timely)), w(dated)), dated.length],
    efficiency: [paced.length ? round((sum(paced.map((y) => Math.min(1, y.may! / Math.max(1, y.x.j.netMinutes)) * y.x.t.points)) / w(paced.map((y) => y.x))) * 100) : null, paced.length],
    quotations: [rate(over.filter((q) => q.sentAt && q.sentAt <= span.asOf).length, over.length), over.length], followups: [rate(fuDue.filter(timely).length, fuDue.length), fuDue.length], workload: [rate(w(open.filter((x) => !late(x))), w(open)), open.length],
    accuracy: [rate(decisions.filter((d) => d.accepted).length, decisions.length), decisions.length], ownership: [shares.length ? round(avg(shares)!) : null, judgedStart.length + lateOnes.length], collaboration: [rate(fresh.filter((x) => inside(x.workedAt)).length, fresh.length), fresh.length], conversion: [rate(decided.filter((r) => r.won).length, decided.length), decided.length],
  };
  return { figures, score: scorecard(raw, p, doneBids.length ? round(w(doneBids) / doneBids.length, 2) : null) };
}
/** Points from rates. A parameter without enough cases gives its weight to the others and is shown as "not enough cases". */
export function scorecard(raw: Record<ScoreParam, [number | null, number]>, p: ProductivityPolicy, complexity: number | null = null): Scorecard {
  const live = SCORE_KEYS.filter((k) => p.weights[k] > 0 && raw[k][0] !== null && raw[k][1] >= p.minCases), purse = sum(live.map((k) => p.weights[k])); const enough = live.length >= p.minParams;
  const params = SCORE_KEYS.map((k): ParamScore => { const [value, cases] = raw[k], on = live.includes(k), points = on ? round(Math.min(100, (value! / p.full[k]) * 100)) : null, used = on ? round((p.weights[k] / purse) * 100, 2) : 0; return { key: k, value: on ? value : null, cases, full: p.full[k], points, weight: p.weights[k], used, gives: on ? round((points! * p.weights[k]) / purse, 2) : 0 }; });
  return { overall: enough ? round(sum(params.map((x) => x.gives))) : null, why: enough ? null : `Fewer than ${p.minParams} parameters have at least ${p.minCases} cases`, params, complexity };
}
export const SCORE_BANDS = [{ from: 90, label: "Outstanding", color: "#0f9d6b" }, { from: 75, label: "Strong", color: "#0e8fb3" }, { from: 60, label: "Steady", color: "#3b6fe0" }, { from: 40, label: "Needs support", color: "#d97706" }, { from: 0, label: "Needs attention", color: "#d4373e" }] as const;
export const scoreBand = (v: number | null) => (v === null ? null : SCORE_BANDS.find((b) => v >= b.from)!);
/** 1, 2, 2, 4. Whoever has too few cases gets no place instead of the last one. */
export function scoreRanks<T extends { score: { overall: number | null } }>(rows: T[]): Map<T, number> {
  const l = rows.filter((r) => r.score.overall !== null).sort((a, b) => b.score.overall! - a.score.overall!); const out = new Map<T, number>();
  l.forEach((r, i) => out.set(r, i && l[i - 1].score.overall === r.score.overall ? out.get(l[i - 1])! : i + 1)); return out;
}

// ------------------------------------------------------------------ Appraisals
export const APPRAISAL_STEPS = {
  SELF: { label: "Self-evaluation", text: "The employee writes the own view" }, REVIEW: { label: "Manager review", text: "The manager writes the feedback" },
  SHARED: { label: "Shared", text: "The employee reads the result and can answer" }, CLOSED: { label: "Closed", text: "Final. Nothing can be changed any more" }, CANCELLED: { label: "Withdrawn", text: "Ended without a result. It stays in the history" },
} as const;
export type AppraisalStep = keyof typeof APPRAISAL_STEPS;
export const RATINGS = { 5: "Outstanding", 4: "Exceeds expectations", 3: "Meets expectations", 2: "Partly meets expectations", 1: "Needs improvement" } as const;
export const SELF_FIELDS = { achievements: "What went well", challenges: "What was difficult", learning: "What I learned", support: "Support I need", goals: "My goals for the next period" } as const;
export const REVIEW_FIELDS = { summary: "Overall feedback", strengths: "Strengths", improvements: "Areas to improve", goals: "Agreed goals" } as const;
export type SelfField = keyof typeof SELF_FIELDS; export type ReviewField = keyof typeof REVIEW_FIELDS;
