import { describe, expect, it } from "vitest";
import { blockedTime, complexityOf, DEFAULT_PRODUCTIVITY, joinBlocks, judge, performanceOf, periodBefore, productivityPolicy, scoreBand, scorecard, scorePeriod, scoreRanks, SCORE_KEYS, weightsProblem, type PerfTask, type PersonFacts, type ScoreParam } from "./productivity";
import { tatMinutes, workMinutes, type TatCalendar } from "./tat";

/** Monday to Friday, 9 to 17, UTC. December 7 2026 is a Monday. */
const cal = { timezone: "UTC", workingDays: [1, 2, 3, 4, 5], start: "09:00", end: "17:00", holidays: ["2026-12-09"] } as TatCalendar;
const d = (s: string) => new Date(`2026-12-${s}:00Z`);
const task = (o: Partial<PerfTask> = {}): PerfTask => ({ id: Math.random().toString(), kind: "BID", uid: "a", dealId: Math.random().toString(), duty: null, assignedAt: d("07T09:00"), dueAt: d("08T17:00"), startedAt: d("07T10:00"), doneAt: null, endedAt: null, droppedAt: null, points: 1, allowed: null, blocks: [], explained: false, ...o });
const facts = (tasks: PerfTask[], o: Partial<PersonFacts> = {}): PersonFacts => ({ tasks, quotes: [], decisions: [], results: [], parts: [], alone: new Set(), sent: new Set(), ...o });
const span = { from: d("01T00:00"), to: new Date("2027-01-01T00:00:00Z"), asOf: d("18T17:00") };

describe("Fair time", () => {
  it("does not count nights, weekends and holidays as late", () => {
    // Due Tuesday evening, done Thursday 9:00. Wednesday is a holiday.
    expect(judge(task({ doneAt: d("10T09:00") }), span.asOf, cal)).toMatchObject({ state: "DONE", delay: "NONE", lateMinutes: 0 });
    expect(judge(task({ doneAt: d("10T11:00") }), span.asOf, cal)).toMatchObject({ delay: "OWN", lateMinutes: 120, netMinutes: 18 * 60 });
  });
  it("takes waiting out once, also when two causes overlap", () => {
    const blocks = [{ from: d("07T10:00"), to: d("07T14:00"), cause: "VENDOR" as const }, { from: d("07T12:00"), to: d("07T15:00"), cause: "LEAVE" as const }];
    expect(joinBlocks(blocks, d("07T09:00"), d("07T17:00"))).toHaveLength(1); expect(blockedTime(blocks, d("07T09:00"), d("07T17:00"), cal)).toBe(300);
    expect(judge(task({ doneAt: d("10T11:00"), blocks }), span.asOf, cal)).toMatchObject({ delay: "EXTERNAL", lateMinutes: 0, blockedMinutes: 300 });
  });
  it("judges an earlier moment without knowing what came later", () => {
    const t = task({ doneAt: d("10T11:00") }); expect(judge(t, d("08T12:00"), cal)).toMatchObject({ state: "OPEN", delay: "NONE" }); expect(judge(t, d("10T10:00"), cal)).toMatchObject({ state: "OPEN", delay: "OWN" });
    expect(judge(task({ endedAt: d("08T10:00") }), span.asOf, cal).state).toBe("MOVED"); expect(judge(task({ droppedAt: d("08T10:00") }), span.asOf, cal).state).toBe("DROPPED");
  });
});

describe("Figures and score", () => {
  const run = (f: PersonFacts, p = DEFAULT_PRODUCTIVITY) => performanceOf(f, "a", span, p, cal, null); const value = (r: ReturnType<typeof run>, k: ScoreParam) => r.score.params.find((x) => x.key === k)!;
  it("never lowers a score for cancelled, handed over or blocked work", () => {
    const good = [0, 1, 2].map(() => task({ doneAt: d("08T12:00") })); const wait = task({ blocks: [{ from: d("07T09:00"), to: null, cause: "CLIENT_INFO" }] });
    const r = run(facts([...good, task({ droppedAt: d("10T10:00") }), task({ endedAt: d("11T10:00") }), wait])); expect(r.figures).toMatchObject({ completed: 3, cancelled: 1, reassigned: 1, pending: 1, overdue: 0, lateExternal: 1 }); expect(value(r, "completion").value).toBe(100); expect(value(r, "deadline").value).toBe(100);
  });
  it("counts one bid once although it was given twice", () => { const r = run(facts([task({ dealId: "x", endedAt: d("08T10:00") }), task({ dealId: "x", assignedAt: d("10T09:00"), dueAt: d("14T17:00"), doneAt: d("11T12:00") })])); expect(r.figures.assigned).toBe(1); expect(r.figures.completed).toBe(1); });
  it("gives big bids more weight than small ones", () => { const r = run(facts([task({ points: 4, doneAt: d("08T12:00") }), task({ points: 1, doneAt: d("08T12:00") }), task({ points: 1, doneAt: d("11T12:00") })])); expect(value(r, "deadline").value).toBeCloseTo(83.3, 1); });
  it("shows no score without enough cases and says why", () => { const r = run(facts([task({ doneAt: d("08T12:00") })])); expect(r.score.overall).toBeNull(); expect(r.score.why).toContain("Fewer than 3"); expect(value(r, "deadline").value).toBeNull(); });
  it("credits only recorded decisions as corrections", () => { const r = run(facts([], { decisions: [{ dealId: "x", uid: "a", at: d("08T10:00"), accepted: false }, { dealId: "y", uid: "b", at: d("08T10:00"), accepted: false }] })); expect(r.figures.corrections).toBe(1); });
  it("passes the weight of an unknown parameter to the others", () => {
    const raw = Object.fromEntries(SCORE_KEYS.map((k) => [k, [null, 0]])) as unknown as Record<ScoreParam, [number | null, number]>; raw.completion = [100, 5]; raw.deadline = [50, 5]; raw.accuracy = [80, 5]; const s = scorecard(raw, DEFAULT_PRODUCTIVITY);
    expect(s.overall).toBe(Math.round((20 * 100 + 20 * 50 + 10 * 80) / 50 * 10) / 10); expect(s.params.find((x) => x.key === "completion")!.used).toBe(40);
  });
  it("gives equal scores the same place and no place without a score", () => { const row = (overall: number | null) => ({ score: { overall } }); const l = [row(80), row(null), row(90), row(80), row(70)]; const r = scoreRanks(l); expect(l.map((x) => r.get(x) ?? null)).toEqual([2, null, 1, 2, 4]); expect(scoreBand(null)).toBeNull(); expect(scoreBand(75)!.label).toBe("Strong"); });
});

describe("Rules and periods", () => {
  it("refuses weights that hide a single figure", () => { const w = DEFAULT_PRODUCTIVITY.weights; expect(weightsProblem(w)).toBeNull(); expect(weightsProblem({ ...w, deadline: 21 })).toContain("101"); expect(weightsProblem({ ...w, deadline: 60 })).toContain("50%"); expect(weightsProblem({ ...w, deadline: -1 })).toContain("below zero"); });
  it("fills gaps and keeps what the Console set", () => { const p = productivityPolicy({ minCases: 5, weights: { deadline: 90 }, alerts: { inactive: { after: 9999 } } }); expect(p.minCases).toBe(5); expect(p.weights).toEqual(DEFAULT_PRODUCTIVITY.weights); expect(p.alerts.inactive).toMatchObject({ after: 500, on: true }); expect(productivityPolicy({}, p).minCases).toBe(5); });
  it("follows the financial year", () => {
    expect(scorePeriod("YEAR", "2026-12-26", 4)).toMatchObject({ first: "2026-04-01", last: "2027-03-31" }); expect(scorePeriod("HALF", "2026-12-26", 4)).toMatchObject({ first: "2026-10-01", last: "2027-03-31" }); expect(scorePeriod("QUARTER", "2027-02-01", 4)).toMatchObject({ first: "2027-01-01", last: "2027-03-31", label: "Q4 2026/27" });
    expect(scorePeriod("WEEK", "2026-12-27")).toMatchObject({ first: "2026-12-21", last: "2026-12-27" }); expect(periodBefore("MONTH", "2027-01-01")).toMatchObject({ first: "2026-12-01", last: "2026-12-31" }); expect(periodBefore("QUARTER", "2026-04-01", 4)).toMatchObject({ first: "2026-01-01" });
  });
  it("weighs a bid by its size, up to a limit", () => { const c = DEFAULT_PRODUCTIVITY.complexity; expect(complexityOf({ countries: 1, methods: 1, vendors: 0, rounds: 0 }, c)).toBe(1); expect(complexityOf({ countries: 6, methods: 2, vendors: 3, rounds: 1 }, c)).toBe(2.2); expect(complexityOf({ countries: 90, methods: 9, vendors: 40, rounds: 9 }, c)).toBe(c.max); });
});

describe("Working time by look-up", () => {
  it("gives the same minutes as counting day by day", () => {
    let n = 5; const rnd = () => (n = (n * 48271) % 2147483647) / 2147483647;
    for (const cal of [{ timezone: "Asia/Kolkata", workingDays: [1, 2, 3, 4, 5], start: "09:00", end: "18:00", holidays: ["2026-08-15"] }, { timezone: "Europe/Berlin", workingDays: [0, 1, 2, 3, 4, 5, 6], start: "00:00", end: "24:00", holidays: [] }, { timezone: "America/New_York", workingDays: [2, 4], start: "07:30", end: "12:15", holidays: [] }] as TatCalendar[])
      for (let i = 0; i < 60; i++) { const a = new Date(Date.UTC(2026, 0, 1) + rnd() * 400 * 86400_000), b = new Date(+a + rnd() * 40 * 86400_000); expect(workMinutes(a, b, cal)).toBeCloseTo(tatMinutes(a, b, "working", cal), 6); }
  });
});
