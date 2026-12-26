import { describe, expect, it } from "vitest";
import { ALERT_KINDS, alertsFor, completeCounts, consistency, DEFAULT_WORK, fairTarget, quietMinutes, sanitizeWork, targetsOf, WORK_ACTIONS, WORK_FIGURES, workRates, workStatus, type AlertFacts, type StatusFacts } from "./work";

const cal = { timezone: "Asia/Kolkata", workingDays: [1, 2, 3, 4, 5], start: "09:00", end: "18:00", holidays: ["2027-01-26"] };
const at = (s: string) => new Date(`${s}+05:30`);
const now = at("2027-01-20T15:00:00"); // a Wednesday
const facts = (x: Partial<StatusFacts> = {}): StatusFacts => ({ presence: "ONLINE", absence: null, editing: false, lastWorkAt: null, lastSeenAt: now, joinedAt: at("2026-01-01T09:00:00"), ...x });
const status = (x: Partial<StatusFacts>) => workStatus(facts(x), DEFAULT_WORK, cal, now);

describe("live status", () => {
  it("tells apart who has the application open and who is working on something", () => {
    expect(status({})).toBe("ACTIVE"); expect(status({ editing: true })).toBe("PROGRESS"); expect(status({ lastWorkAt: at("2027-01-20T14:50:00") })).toBe("BUSY"); expect(status({ lastWorkAt: at("2027-01-20T14:30:00") })).toBe("ACTIVE");
    expect(status({ presence: "AWAY" })).toBe("AWAY"); expect(status({ presence: "AWAY", editing: true })).toBe("AWAY"); for (const p of ["BUSY", "DND", "MEETING"] as const) expect(status({ presence: p })).toBe("BUSY");
  });
  it("calls nobody inactive during leave, meetings, offline work, evenings, weekends or holidays", () => {
    const long = { presence: "OFFLINE" as const, lastSeenAt: at("2027-01-18T10:00:00") };
    expect(status(long)).toBe("INACTIVE"); expect(status({ ...long, absence: "LEAVE" })).toBe("LEAVE"); expect(status({ ...long, absence: "MEETING" })).toBe("BUSY"); expect(status({ ...long, absence: "OFFSITE" })).toBe("BUSY");
    expect(status({ ...long, lastSeenAt: at("2027-01-20T10:00:00") })).toBe("OFFLINE"); expect(status({ ...long, lastWorkAt: at("2027-01-20T09:30:00") })).toBe("OFFLINE");
    // Friday 17:00 to Monday 10:00 is two working hours, not sixty-five.
    expect(quietMinutes({ lastSeenAt: at("2027-01-22T17:00:00"), lastWorkAt: null, joinedAt: at("2026-01-01T00:00:00") }, cal, at("2027-01-25T10:00:00"))).toBe(120);
    expect(quietMinutes({ lastSeenAt: at("2027-01-25T17:00:00"), lastWorkAt: null, joinedAt: at("2026-01-01T00:00:00") }, cal, at("2027-01-27T10:00:00"))).toBe(120);
    expect(status({ presence: "OFFLINE", lastSeenAt: null, joinedAt: at("2027-01-20T12:00:00") })).toBe("OFFLINE");
  });
});

describe("figures", () => {
  it("adds up finished steps without automatic e-mails, drafts or failures", () => {
    const c = completeCounts({ bid_submitted: 2, closed_unquoted: 1, cost_completed: 3, fu_client: 4, fu_vendor: 1, fu_manual: 2, fu_auto: 9, fu_failed: 5, reviews: 1, bid_created: 7, cost_revised: 6 });
    expect(c.followups).toBe(7); expect(c.activities).toBe(2 + 1 + 3 + 7 + 1); expect(c.fu_auto).toBe(9);
  });
  it("shows no balanced view from a handful of cases, and volume never changes it", () => {
    expect(workRates({ cost_approved: 1, cost_rejected: 0, cost_completed: 1, cost_revised: 0 }, { due: 2, done: 2, onTime: 2 }).balance).toBeNull();
    const small = workRates({ cost_approved: 4, cost_rejected: 1, cost_completed: 5, cost_revised: 1 }, { due: 10, done: 9, onTime: 9 }), big = workRates({ cost_approved: 400, cost_rejected: 100, cost_completed: 500, cost_revised: 100 }, { due: 1000, done: 900, onTime: 900 });
    expect(small).toEqual(big); expect(small).toEqual({ completion: 90, onTime: 100, firstTime: 80, revision: 20, balance: 90 });
    expect(workRates({ cost_approved: 0, cost_rejected: 0, cost_completed: 0, cost_revised: 0 }, { due: 0, done: 0, onTime: 0 })).toEqual({ completion: null, onTime: null, firstTime: null, revision: null, balance: null });
  });
  it("measures how even the work is", () => { expect(consistency([3, 3, 3, 3])).toBeNull(); expect(consistency([3, 3, 3, 3, 3])).toBe(100); expect(consistency([15, 0, 0, 0, 0])).toBe(0); expect(consistency([0, 0, 0, 0, 0])).toBeNull(); });
  it("explains every figure and never lists passwords or settings in the timeline", () => {
    for (const f of Object.values(WORK_FIGURES)) { expect(f.def.length).toBeGreaterThan(12); expect(f.who).toBeTruthy(); }
    expect(Object.keys(WORK_ACTIONS).filter((k) => /password|settings|mfa|smtp|chat|user\./.test(k))).toEqual([]);
  });
});

describe("targets", () => {
  const t = (scope: string, scopeId: string | null, value: number, metric = "bid_submitted", period = "DAY") => ({ id: `${scope}${value}`, scope: scope as never, scopeId, metric, period, value });
  it("uses the closest target", () => {
    const rows = [t("ORG", null, 2), t("ROLE", "MEMBER", 3), t("TEAM", "a", 4), t("USER", "u1", 5), t("TEAM_TOTAL", "a", 50), t("ORG", null, 20, "followups", "WEEK")]; const v = (p: object) => targetsOf(rows, { id: "x", role: "ADMIN", teamId: null, ...p }).map((x) => x.value);
    expect(v({ id: "u1", role: "MEMBER", teamId: "a" })).toEqual([5, 20]); expect(v({ role: "MEMBER", teamId: "a" })).toEqual([4, 20]); expect(v({ role: "MEMBER" })).toEqual([3, 20]); expect(v({})).toEqual([2, 20]);
  });
  it("becomes smaller with days of leave", () => { expect(fairTarget(10, 5, 0)).toBe(10); expect(fairTarget(10, 5, 2)).toBe(6); expect(fairTarget(1, 5, 4)).toBe(1); expect(fairTarget(10, 5, 5)).toBe(0); });
});

describe("alerts", () => {
  const f = (x: Partial<AlertFacts> = {}, c = {}): AlertFacts => ({ counts: completeCounts(c), late: 0, quietMinutes: 0, absence: null, dayPassed: 80, targets: [], ...x }); const on = sanitizeWork({ alerts: Object.fromEntries(Object.entries(DEFAULT_WORK.alerts).map(([k, r]) => [k, { ...r, on: true }])) }); const kinds = (x: AlertFacts, s = on) => alertsFor(x, s).map((a) => a.kind);
  it("follows the thresholds", () => {
    expect(kinds(f({}, { bid_pending: 15 }))).toEqual([]); expect(kinds(f({}, { bid_pending: 16, bid_overdue: 1, cost_pending: 5, fu_overdue: 1 }))).toEqual(["pending_high", "overdue_bids", "costing_pending", "followups_missed"]);
    expect(kinds(f({ quietMinutes: 479 }))).toEqual([]); expect(kinds(f({ quietMinutes: 480 }))).toEqual(["inactive"]); expect(kinds(f({ late: 1 }))).toEqual(["late_submission"]);
  });
  it("leaves people on leave alone, and never reports a meeting or offline work as inactivity", () => {
    expect(kinds(f({ absence: "LEAVE", quietMinutes: 5000 }, { bid_overdue: 9, bid_pending: 99 }))).toEqual([]); for (const a of ["MEETING", "OFFSITE"] as const) expect(kinds(f({ absence: a, quietMinutes: 5000 }))).toEqual([]); expect(kinds(f({ dayPassed: null, quietMinutes: 5000 }))).toEqual([]);
  });
  it("tells reached, almost reached and behind apart", () => {
    const g = (done: number, x = {}) => kinds(f({ targets: [{ id: "1", metric: "bid_submitted", period: "DAY", value: 5, full: 5, done, scope: "ORG" }], ...x }));
    expect(g(5)).toEqual(["target_reached"]); expect(g(4)).toEqual(["target_close"]); expect(g(3)).toEqual([]); expect(g(2)).toEqual(["target_behind"]); expect(g(2, { dayPassed: 40 })).toEqual([]);
  });
  it("keeps stored rules inside their limits", () => { const s = sanitizeWork({ busyMinutes: 9999, inactiveHours: -3, alerts: { inactive: { on: true, at: 0 } } }); expect([s.busyMinutes, s.inactiveHours, s.alerts.inactive.at]).toEqual([240, 1, 1]); expect(Object.keys(sanitizeWork(null).alerts)).toEqual(Object.keys(ALERT_KINDS)); });
});
