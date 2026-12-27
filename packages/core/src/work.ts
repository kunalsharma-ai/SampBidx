/**
 * Employee Work Status: what every figure means, how a live status is worked out, and how people are compared.
 *
 * Two things are kept apart on purpose:
 *  - being online, which only says that somebody has the application open;
 *  - work, which is counted from finished steps in the bidding records (a quotation sent, a costing completed, a follow-up delivered).
 * No figure is ever worked out from clicks, mouse movements or time in front of the screen.
 */
import type { PresenceStatus } from "./presence";
import { percent, round } from "./bi";
import { tatMinutes, type TatCalendar } from "./tat";

// ------------------------------------------------------------------ Figures
export type WorkGroup = "requests" | "bidding" | "costing" | "followups" | "approvals";
export interface WorkFigure { label: string; group: WorkGroup; /** What is counted, in words people can check */ def: string; /** true: the state at this moment, whatever dates are chosen */ now?: boolean; /** Credited to */ who: string; target?: boolean }
const fig = (group: WorkGroup, label: string, who: string, def: string, o: { now?: boolean; target?: boolean } = {}): WorkFigure => ({ group, label, who, def, ...o });

export const WORK_FIGURES = {
  rfq_assigned: fig("requests", "Bids assigned", "the person who received the bid", "Requests given to the person in these dates. Given twice counts once."),
  rfq_processed: fig("requests", "Requests processed", "the person responsible for the bid", "Requests finished in these dates: the first quotation was sent, or the request was closed without one. Counted once, however often the bid is revised.", { target: true }),
  bid_created: fig("bidding", "Bids created", "the person who entered the bid", "Bids and requests entered by hand in these dates. Lists imported from a file do not count.", { target: true }),
  bid_submitted: fig("bidding", "Bids submitted", "the person who sent it", "Bids whose first quotation was sent to the client in these dates. A revised quotation of the same bid does not count again.", { target: true }),
  bid_completed: fig("bidding", "Bids completed", "the person responsible for the bid", "Bids that reached their final result in these dates: won, lost, cancelled or not quoted."),
  bid_won: fig("bidding", "Won", "the person responsible for the bid", "Bids the client decided for us in these dates, partial awards included."),
  bid_lost: fig("bidding", "Lost", "the person responsible for the bid", "Bids the client decided against us in these dates."),
  bid_rejected: fig("bidding", "Rejected", "the person responsible for the bid", "Requests we decided not to quote (no bid) in these dates."),
  bid_progress: fig("bidding", "In progress", "the person responsible for the bid", "Bids being worked on now: from requirement analysis to quotation preparation.", { now: true }),
  bid_pending: fig("bidding", "Pending", "the person responsible for the bid", "Bids that still have to be submitted, bids in progress included. Bids on hold are not counted.", { now: true }),
  bid_hold: fig("bidding", "On hold", "the person responsible for the bid", "Bids on hold now.", { now: true }),
  bid_client: fig("bidding", "With the client", "the person responsible for the bid", "Bids submitted and waiting for the client's decision now.", { now: true }),
  bid_overdue: fig("bidding", "Overdue", "the person responsible for the bid", "Bids not submitted although the client's date, the internal date or the turnaround time has passed.", { now: true }),
  cost_prepared: fig("costing", "Costings prepared", "the person who entered the first prices", "Bids whose first cost sheet or prices were saved in these dates.", { target: true }),
  cost_completed: fig("costing", "Costings completed", "the person who sent it for approval", "Bids whose costing was finished in these dates, which is when the quotation was sent for approval for the first time.", { target: true }),
  cost_revised: fig("costing", "Costings revised", "the person who changed it", "Bids whose costing was changed in these dates after it had been sent for approval. Several changes of one revision count once."),
  cost_approved: fig("costing", "Costings approved", "the person who asked for the approval", "Bids whose costing was approved in these dates."),
  cost_rejected: fig("costing", "Costings sent back", "the person who asked for the approval", "Bids whose costing was rejected or returned for changes in these dates."),
  cost_pending: fig("costing", "Costing pending", "the person responsible for the bid", "Bids that wait for their costing now: nothing has been entered yet.", { now: true }),
  cost_progress: fig("costing", "Costing in progress", "the person responsible for the bid", "Bids whose costing has been started and is not sent for approval yet.", { now: true }),
  cost_waiting: fig("costing", "Waiting for approval", "the person responsible for the bid", "Quotations that wait for a decision now.", { now: true }),
  fu_client: fig("followups", "Client follow-up e-mails", "the person who sent it", "Follow-up e-mails to clients that the mail server accepted in these dates. Drafts, planned and failed e-mails do not count."),
  fu_auto: fig("followups", "Automatic follow-ups", "the person who set the sequence up", "Follow-up e-mails that a planned sequence sent by itself. Shown separately and not counted as work of the day."),
  fu_vendor: fig("followups", "Vendor follow-ups", "the person who followed up", "Reminders to vendors that the mail server accepted, and follow-ups with a vendor written down by hand."),
  fu_manual: fig("followups", "Follow-ups by hand", "the person the follow-up belongs to", "Planned follow-ups (calls, meetings, messages) marked as completed in these dates."),
  fu_failed: fig("followups", "Not delivered", "the person who sent it", "Follow-up e-mails the mail server refused or that came back."),
  fu_replies: fig("followups", "Responses received", "the person who followed up", "Client answers recorded on bids in these dates, credited to the person responsible for the bid, and answers of vendors to the person who asked."),
  fu_pending: fig("followups", "Pending follow-ups", "the person the follow-up belongs to", "Planned follow-ups that are still open.", { now: true }),
  fu_overdue: fig("followups", "Overdue follow-ups", "the person the follow-up belongs to", "Open follow-ups whose time has passed.", { now: true }),
  fu_tomorrow: fig("followups", "Planned for tomorrow", "the person the follow-up belongs to", "Open follow-ups for tomorrow, planned e-mails included.", { now: true }),
  reviews: fig("approvals", "Approvals decided", "the person who decided", "Quotations of others that the person approved, rejected or returned in these dates.", { target: true }),
  activities: fig("requests", "Completed activities", "the person who did it", "Finished steps of work: bids submitted, requests closed without a quotation, costings completed, follow-ups done by the person and approvals decided."),
  followups: fig("followups", "Follow-ups sent", "the person who followed up", "Client e-mails, vendor follow-ups and follow-ups by hand together. Automatic e-mails are not included.", { target: true }),
} as const satisfies Record<string, WorkFigure>;
export type WorkKey = keyof typeof WORK_FIGURES;
export const WORK_KEYS = Object.keys(WORK_FIGURES) as WorkKey[];
export const figureOf = (k: WorkKey): WorkFigure => WORK_FIGURES[k];
/** Counted from dated events, straight from the records. The other figures follow from these or describe the present. */
export const EVENT_KEYS = WORK_KEYS.filter((k) => !figureOf(k).now && k !== "activities" && k !== "followups");
export const NOW_KEYS = WORK_KEYS.filter((k) => figureOf(k).now);
export type WorkCounts = Record<WorkKey, number>;
/** Closed without a quotation is work too: somebody read the request and decided. Helper event, not shown on its own. */
export type RawCounts = Partial<Record<WorkKey | "closed_unquoted", number>>;

export function completeCounts(raw: RawCounts): WorkCounts {
  const c = Object.fromEntries(WORK_KEYS.map((k) => [k, raw[k] ?? 0])) as WorkCounts;
  c.followups = c.fu_client + c.fu_vendor + c.fu_manual;
  c.activities = c.bid_submitted + (raw.closed_unquoted ?? 0) + c.cost_completed + c.followups + c.reviews;
  return c;
}
export const addCounts = (list: WorkCounts[]): WorkCounts => Object.fromEntries(WORK_KEYS.map((k) => [k, list.reduce((a, c) => a + c[k], 0)])) as WorkCounts;

/** Work that had to be done in the chosen dates, and what became of it. */
export interface DueCounts { due: number; done: number; onTime: number }
/** At least this many cases before a rate is shown, so one single bid never makes a judgement. */
export const ENOUGH = 3;
export interface WorkRates { completion: number | null; onTime: number | null; firstTime: number | null; revision: number | null; /** Average of the first three, when at least two are known */ balance: number | null }
export function workRates(c: Pick<WorkCounts, "cost_approved" | "cost_rejected" | "cost_completed" | "cost_revised">, d: DueCounts): WorkRates {
  const decided = c.cost_approved + c.cost_rejected;
  const completion = d.due ? percent(d.done, d.due) : null, onTime = d.done ? percent(d.onTime, d.done) : null, firstTime = decided ? percent(c.cost_approved, decided) : null;
  const known = [d.due >= ENOUGH ? completion : null, d.done >= ENOUGH ? onTime : null, decided >= ENOUGH ? firstTime : null].filter((x): x is number => x !== null);
  return { completion, onTime, firstTime, revision: c.cost_completed ? round((c.cost_revised / c.cost_completed) * 100, 0) : null, balance: known.length >= 2 ? round(known.reduce((a, b) => a + b, 0) / known.length, 0) : null };
}
export const RATE_DEFS = {
  completion: "Bids and planned follow-ups that were due in these dates and are done, divided by all that were due. Cancelled ones are left out.",
  onTime: "Of what was due in these dates and is done: the share finished before its deadline. For bids this is the turnaround time, or the client's date when no turnaround time runs.",
  firstTime: "Costings approved divided by all costings decided in these dates, so work that did not have to come back.",
  revision: "Costings changed after they were sent for approval, for every 100 costings completed. Clients often ask for changes, so a high value is not a mistake of the person.",
  balance: `Average of completion, on-time work and costings accepted the first time. It needs two of the three rates with at least ${ENOUGH} cases each. The amount of work never raises it.`,
} as const;

/** How even the work of a person is over working days: 100 means the same every day. Needs five working days. */
export function consistency(perDay: number[]): number | null {
  if (perDay.length < 5) return null; const m = perDay.reduce((a, b) => a + b, 0) / perDay.length; if (!m) return null;
  const sd = Math.sqrt(perDay.reduce((a, b) => a + (b - m) ** 2, 0) / perDay.length); return Math.max(0, Math.round(100 - Math.min(100, (sd / m) * 100)));
}

// ------------------------------------------------------------------ Live status
export const WORK_STATUS = ["PROGRESS", "BUSY", "ACTIVE", "AWAY", "LEAVE", "OFFLINE", "INACTIVE"] as const;
export type WorkStatus = (typeof WORK_STATUS)[number];
export const WORK_STATUS_INFO: Record<WorkStatus, { label: string; color: string; text: string }> = {
  PROGRESS: { label: "In Progress", color: "#2563eb", text: "Has a bid or request open for editing at this moment" },
  BUSY: { label: "Busy", color: "#ea580c", text: "Working on an assignment, in a meeting, or chose Busy" },
  ACTIVE: { label: "Active", color: "#16a34a", text: "Has the application open and is available" },
  AWAY: { label: "Away", color: "#eab308", text: "Has the application open but has not used it for a while" },
  LEAVE: { label: "On leave", color: "#8b5cf6", text: "Leave is recorded for today" },
  OFFLINE: { label: "Offline", color: "#94a3b8", text: "Does not have the application open" },
  INACTIVE: { label: "Inactive", color: "#dc2626", text: "Neither signed in nor any recorded work for the time set in the rules, counted in working hours" },
};
export const WORK_STATUS_ORDER = Object.fromEntries(WORK_STATUS.map((s, i) => [s, i])) as Record<WorkStatus, number>;
export const isOnline = (s: WorkStatus) => ["PROGRESS", "BUSY", "ACTIVE", "AWAY"].includes(s);

export const ABSENCE_KINDS = { LEAVE: "Leave", MEETING: "Meeting", OFFSITE: "Work away from the screen" } as const;
export type AbsenceKind = keyof typeof ABSENCE_KINDS;
export interface StatusFacts {
  presence: PresenceStatus; /** Entered under Leave and offline work, and valid now */ absence: AbsenceKind | null;
  /** Has a record open for editing */ editing: boolean; /** Last finished or saved step of work */ lastWorkAt: Date | null; /** Last time the application was used */ lastSeenAt: Date | null; /** Nothing before this can be expected */ joinedAt: Date;
}
export function workStatus(f: StatusFacts, s: Pick<WorkSettings, "busyMinutes" | "inactiveHours">, cal: TatCalendar, now = new Date()): WorkStatus {
  if (f.absence === "LEAVE") return "LEAVE";
  if (f.presence !== "OFFLINE") {
    if (f.absence === "MEETING" || f.absence === "OFFSITE") return "BUSY";
    if (f.editing && f.presence !== "AWAY") return "PROGRESS";
    if (["BUSY", "DND", "MEETING"].includes(f.presence)) return "BUSY";
    if (f.presence === "AWAY") return "AWAY";
    return f.lastWorkAt && +now - +f.lastWorkAt < s.busyMinutes * 60_000 ? "BUSY" : "ACTIVE";
  }
  if (f.absence) return "BUSY";
  return quietMinutes(f, cal, now) >= s.inactiveHours * 60 ? "INACTIVE" : "OFFLINE";
}
/** Working minutes since the person was last seen or last did something. Evenings, weekends and holidays never count. */
export function quietMinutes(f: Pick<StatusFacts, "lastWorkAt" | "lastSeenAt" | "joinedAt">, cal: TatCalendar, now = new Date()): number {
  return tatMinutes(new Date(Math.max(+f.joinedAt, +(f.lastWorkAt ?? 0), +(f.lastSeenAt ?? 0))), now, "working", cal);
}

// ------------------------------------------------------------------ Rules
export const ALERT_KINDS = {
  pending_high: { label: "Many pending bids", unit: "bids", text: "Somebody has more pending bids than this.", min: 1, max: 1000 },
  overdue_bids: { label: "Overdue bids", unit: "bids", text: "Somebody has at least this many bids past their deadline.", min: 1, max: 1000 },
  costing_pending: { label: "Costing not started", unit: "bids", text: "Somebody has at least this many bids waiting for a costing.", min: 1, max: 1000 },
  followups_missed: { label: "Missed follow-ups", unit: "follow-ups", text: "Somebody has at least this many follow-ups past their time.", min: 1, max: 1000 },
  late_submission: { label: "Late submissions", unit: "bids", text: "Somebody submitted at least this many bids after the deadline today.", min: 1, max: 1000 },
  inactive: { label: "No sign of work", unit: "working hours", text: "Somebody was neither signed in nor recorded any work for so many working hours. Never during leave, a meeting or offline work.", min: 1, max: 200 },
  target_behind: { label: "Behind the daily target", unit: "% of the working day", text: "This share of the working day is over, and a daily target is not even half reached.", min: 30, max: 100 },
  target_close: { label: "Target almost reached", unit: "% of the target", text: "A daily target is reached to at least this share.", min: 50, max: 99 },
  target_reached: { label: "Target reached", unit: "% of the target", text: "A daily target is reached.", min: 100, max: 300 },
} as const;
export type AlertKind = keyof typeof ALERT_KINDS;
export const GOOD_ALERTS: AlertKind[] = ["target_close", "target_reached"];
export interface AlertRule { on: boolean; at: number; /** The person concerned */ person: boolean; /** Bid Managers of the team */ managers: boolean; supers: boolean }
export interface WorkSettings {
  /** Recorded work this recent counts as Busy */ busyMinutes: number;
  /** Working hours without any sign before somebody counts as Inactive */ inactiveHours: number;
  /** Keep the time people have the application open and use it */ activeTime: boolean;
  alerts: Record<AlertKind, AlertRule>;
}
const al = (on: boolean, at: number, person: boolean, managers: boolean, supers = false): AlertRule => ({ on, at, person, managers, supers });
export const DEFAULT_WORK: WorkSettings = {
  busyMinutes: 20, inactiveHours: 8, activeTime: true,
  alerts: {
    pending_high: al(true, 15, false, true), overdue_bids: al(true, 1, true, true), costing_pending: al(true, 5, true, true), followups_missed: al(true, 1, true, false), late_submission: al(true, 1, false, true),
    inactive: al(false, 8, false, true), target_behind: al(false, 75, true, false), target_close: al(true, 80, true, false), target_reached: al(true, 100, true, false),
  },
};
export const WORK_LIMITS = { busyMinutes: [5, 240], inactiveHours: [1, 80] } as const;
export function sanitizeWork(raw: unknown): WorkSettings {
  const r = (raw && typeof raw === "object" ? raw : {}) as Partial<WorkSettings>; const num = (v: unknown, lo: number, hi: number, d: number) => (typeof v === "number" && Number.isFinite(v) ? Math.min(hi, Math.max(lo, Math.round(v))) : d); const yes = (v: unknown, d: boolean) => (typeof v === "boolean" ? v : d);
  return {
    busyMinutes: num(r.busyMinutes, ...WORK_LIMITS.busyMinutes, DEFAULT_WORK.busyMinutes), inactiveHours: num(r.inactiveHours, ...WORK_LIMITS.inactiveHours, DEFAULT_WORK.inactiveHours), activeTime: yes(r.activeTime, true),
    alerts: Object.fromEntries((Object.keys(ALERT_KINDS) as AlertKind[]).map((k) => { const d = DEFAULT_WORK.alerts[k], a: Partial<AlertRule> = r.alerts?.[k] ?? {}; return [k, { on: yes(a.on, d.on), at: num(a.at, ALERT_KINDS[k].min, ALERT_KINDS[k].max, d.at), person: yes(a.person, d.person), managers: yes(a.managers, d.managers), supers: yes(a.supers, d.supers) }]; })) as Record<AlertKind, AlertRule>,
  };
}
export interface AlertFacts { counts: WorkCounts; late: number; quietMinutes: number; absence: AbsenceKind | null; /** Share of today's working hours that is over, 0 to 100. Null on a day off. */ dayPassed: number | null; targets: WorkTargetState[] }
/** The alerts that apply to one person now. Nobody on leave is ever reported. */
export function alertsFor(f: AlertFacts, s: WorkSettings): { kind: AlertKind; value: number; at: number; metric?: WorkKey }[] {
  if (f.absence === "LEAVE") return []; const out: { kind: AlertKind; value: number; at: number; metric?: WorkKey }[] = []; const r = s.alerts;
  const over = (kind: AlertKind, value: number, more = false) => { if (r[kind].on && (more ? value > r[kind].at : value >= r[kind].at)) out.push({ kind, value, at: r[kind].at }); };
  over("pending_high", f.counts.bid_pending, true); over("overdue_bids", f.counts.bid_overdue); over("costing_pending", f.counts.cost_pending); over("followups_missed", f.counts.fu_overdue); over("late_submission", f.late);
  if (!f.absence && f.dayPassed !== null) over("inactive", Math.floor(f.quietMinutes / 60));
  for (const t of f.targets.filter((x) => x.period === "DAY" && x.value > 0)) {
    const p = Math.floor((t.done / t.value) * 100);
    if (r.target_reached.on && p >= r.target_reached.at) out.push({ kind: "target_reached", value: t.done, at: t.value, metric: t.metric });
    else if (r.target_close.on && p >= r.target_close.at) out.push({ kind: "target_close", value: t.done, at: t.value, metric: t.metric });
    else if (r.target_behind.on && !f.absence && f.dayPassed !== null && f.dayPassed >= r.target_behind.at && p < 50) out.push({ kind: "target_behind", value: t.done, at: t.value, metric: t.metric });
  }
  return out;
}

// ------------------------------------------------------------------ Targets
export const TARGET_PERIODS = { DAY: "Every working day", WEEK: "Every week", MONTH: "Every month" } as const;
export type TargetPeriod = keyof typeof TARGET_PERIODS;
export const TARGET_SCOPES = { ORG: "Everyone", ROLE: "A role", TEAM: "Each person of a team", USER: "One person", TEAM_TOTAL: "A team together" } as const;
export type TargetScope = keyof typeof TARGET_SCOPES;
export const WORK_TARGET_METRICS = [...WORK_KEYS.filter((k) => figureOf(k).target), "completion"] as TargetMetric[];
export type TargetMetric = WorkKey | "completion";
export const targetLabel = (m: TargetMetric) => (m === "completion" ? "Completion rate (%)" : figureOf(m).label);
export interface TargetRow { id: string; scope: TargetScope; scopeId: string | null; metric: string; period: string; value: number }
export interface WorkTargetState { id: string; metric: WorkKey; period: TargetPeriod; /** After days of leave were taken off */ value: number; full: number; done: number; scope: TargetScope }
const NEAR: TargetScope[] = ["USER", "TEAM", "ROLE", "ORG"];
/** The targets of one person: the closest one wins, so a personal target replaces the one of the team, the role or everyone. */
export function targetsOf<T extends TargetRow>(rows: T[], p: { id: string; role: string; teamId: string | null }): T[] {
  const best = new Map<string, T>();
  for (const r of rows) {
    if (r.scope === "TEAM_TOTAL" || !(r.scope === "ORG" || r.scopeId === (r.scope === "ROLE" ? p.role : r.scope === "TEAM" ? p.teamId : p.id))) continue;
    const k = `${r.metric}:${r.period}`, had = best.get(k); if (!had || NEAR.indexOf(r.scope) < NEAR.indexOf(had.scope)) best.set(k, r);
  }
  return [...best.values()].filter((r) => r.value > 0);
}
/** Days of leave make a weekly or monthly target smaller, in proportion. Rates stay as they are. */
export const fairTarget = (value: number, workingDays: number, leaveDays: number) => (workingDays <= 0 ? value : leaveDays >= workingDays ? 0 : Math.max(1, Math.ceil(value * ((workingDays - leaveDays) / workingDays))));

// ------------------------------------------------------------------ Timeline
export const WORK_CATEGORIES = { session: "Sign-in", request: "Requests", bid: "Bidding", costing: "Costing", approval: "Approvals", followup: "Follow-ups", vendor: "Vendors", client: "Clients", other: "Other work" } as const;
export type WorkCategory = keyof typeof WORK_CATEGORIES;
const L = (c: WorkCategory, text: string) => ({ c, text });
/** Entries of the activity log that are steps of work, in words. Anything not listed (settings, passwords, views) does not appear in the timeline. */
export const WORK_ACTIONS: Record<string, { c: WorkCategory; text: string }> = {
  "auth.logout": L("session", "Signed out"),
  "rfq.opened": L("request", "Opened an assigned request"), "rfq.created": L("request", "Entered a request"), "rfq.updated": L("request", "Updated a request"), "rfq.reviewed": L("request", "Reviewed the requirements"), "rfq.assigned": L("request", "Assigned a request"), "rfq.reassigned": L("request", "Gave a request to another person"), "bid.duty_given": L("request", "Gave a responsibility on a bid"), "bid.duty_ended": L("request", "Ended a responsibility on a bid"), "bid.duty_done": L("bid", "Finished a responsibility on a bid"), "rfq.claimed": L("request", "Took on a request"), "rfq.stage_changed": L("request", "Moved a request to the next step"), "rfq.team_changed": L("request", "Changed the team of a request"), "rfq.files_added": L("request", "Added files to a request"), "rfq.clarification_resolved": L("request", "Answered a clarification"), "rfq.reminder_sent": L("request", "Reminded a colleague"),
  "bid.created": L("bid", "Started a bid"), "bid.updated": L("bid", "Updated a bid"), "bid.recipients_changed": L("bid", "Changed the recipients of a bid"), "bid.countries_saved": L("bid", "Updated countries and samples"), "bid.countries_bulk_apply": L("bid", "Updated countries and samples"), "bid.sample_allocated": L("bid", "Allocated the sample"), "bid.feasibility": L("bid", "Checked the feasibility"), "bid.remark": L("bid", "Wrote a remark"), "bid.submitted": L("bid", "Submitted a bid"), "bid.quotation_emailed": L("bid", "E-mailed a quotation"), "bid.submission_updated": L("bid", "Updated a submission"), "bid.status_changed": L("bid", "Changed the status of a bid"), "bid.reason_changed": L("bid", "Recorded the reason of the result"), "bid.assigned": L("bid", "Assigned a bid"), "quotation.details_saved": L("bid", "Wrote the quotation"), "document.generated": L("bid", "Made a quotation document"), "bid.client_negotiation": L("bid", "Recorded a negotiation"),
  "costing.saved": L("costing", "Saved the cost sheet"), "bid.pricing_saved": L("costing", "Saved the prices"), "bid.vendor_costs_applied": L("costing", "Applied vendor prices"), "bid.submitted_for_approval": L("costing", "Completed a costing and sent it for approval"), "bid.auto_approved": L("costing", "Completed a costing, approved by the rules"),
  "bid.approved": L("approval", "Approved a quotation"), "bid.rejected": L("approval", "Rejected a quotation"), "bid.returned_for_revision": L("approval", "Returned a quotation for changes"), "bid.escalated": L("approval", "Passed a decision on"), "review.requested": L("approval", "Asked for a review"),
  "followup.create": L("followup", "Planned follow-up e-mails"), "followup.send_now": L("followup", "Sent a follow-up e-mail"), "followup.approve": L("followup", "Approved a follow-up e-mail"), "followup.consolidated": L("followup", "Sent one follow-up for several bids"), "followup.task_created": L("followup", "Planned a follow-up"), "followup.task_complete": L("followup", "Completed a follow-up"), "followup.task_reschedule": L("followup", "Moved a follow-up"), "bid.client_reply": L("followup", "Recorded a client response"),
  "procurement.rfq_created": L("vendor", "Prepared a vendor request"), "procurement.rfq_sent": L("vendor", "Sent a request to vendors"), "procurement.vendors_invited": L("vendor", "Invited vendors"), "procurement.reminder_sent": L("vendor", "Sent a vendor follow-up"), "procurement.quote_entered": L("vendor", "Entered a vendor price"), "procurement.vendors_selected": L("vendor", "Selected vendors"), "procurement.negotiation": L("vendor", "Negotiated with a vendor"), "procurement.po_issued": L("vendor", "Issued a purchase order"), "vendor.added": L("vendor", "Added a vendor"), "vendor.updated": L("vendor", "Updated a vendor"), "vendor.activity_added": L("vendor", "Wrote down a vendor activity"),
  "company.created": L("client", "Added a company"), "company.updated": L("client", "Updated a company"), "company.contact_added": L("client", "Added a contact"), "company.contact_changed": L("client", "Changed a contact"), "company.contact_primary": L("client", "Chose the main contact"), "company.contact_deactivated": L("client", "Deactivated a contact"), "company.contact_reactivated": L("client", "Reactivated a contact"), "company.document_added": L("client", "Added a company document"),
  "change_order.create": L("other", "Started a change order"), "contract.create": L("other", "Started a contract"),
};
export const WORK_ACTION_KEYS = Object.keys(WORK_ACTIONS);
export const actionsOf = (c: WorkCategory) => WORK_ACTION_KEYS.filter((k) => WORK_ACTIONS[k].c === c);
/** Shows as the status of a timeline entry. */
export const DONE_ACTIONS = ["bid.submitted", "bid.quotation_emailed", "bid.submitted_for_approval", "bid.auto_approved", "bid.approved", "bid.rejected", "bid.returned_for_revision", "followup.send_now", "followup.consolidated", "followup.task_complete", "procurement.rfq_sent", "procurement.reminder_sent", "procurement.vendors_selected", "procurement.po_issued"];

export const WORK_TRACKED = [
  { on: true, text: "Bids entered, submitted and closed, with the person who did it" }, { on: true, text: "Costings prepared, completed, revised, approved and sent back" }, { on: true, text: "Follow-up e-mails the mail server accepted, refused or returned, and follow-ups completed by hand" },
  { on: true, text: "Sign-in, sign-out and the time the application is open and in use" }, { on: true, text: "Leave, meetings and work away from the screen, when they are entered" },
  { on: false, text: "Keystrokes, mouse movements, screenshots, cameras or other programs" }, { on: false, text: "The content of private messages" }, { on: false, text: "Location" },
] as const;
