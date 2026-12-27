import { describe, expect, it } from "vitest";
import { byHand, cleanStages, confirmProblem, dutiesOf, gateProblems, GUIDE_STEPS, links, nextStages, PROCESS_MODULES, PROCESS_SIGNAL_KEYS, processFor, processProblems, processProgress, processRows, reportingLines, scopeFit, STANDARD_STAGES, SYSTEM_FEATURES, WHOLE_COMPANY, type HandMark, type OrgPerson, type ProcessFacts, type ProcessRef, type ProcessSignal, type ProcessStage } from "./index";

const T0 = new Date("2026-12-01T09:00:00Z"), H = 3600_000; const at = (h: number) => new Date(+T0 + h * H);
const facts = (s: Partial<Record<ProcessSignal, number>>, x: Partial<ProcessFacts> = {}): ProcessFacts => ({ createdAt: T0, signals: Object.fromEntries(Object.entries(s).map(([k, h]) => [k, { at: at(h!), by: "u", n: 1 }])), again: [], round: 1, onHold: null, returned: null, negotiating: false, closed: false, result: null, deadline: null, info: [], marks: [], ...x });
const run = (f: ProcessFacts, h = 100, stages = STANDARD_STAGES) => processProgress(stages, f, at(h)); const states = (f: ProcessFacts, h?: number, stages?: ProcessStage[]) => Object.fromEntries(run(f, h, stages).stages.map((s) => [s.key, s.state]));
const change = (key: string, x: Partial<ProcessStage>) => STANDARD_STAGES.map((s) => (s.key === key ? { ...s, ...x } : s));
const hand = (key: string, name: string, x: Partial<ProcessStage> = {}): ProcessStage => ({ ...STANDARD_STAGES[0], key, name, activities: [{ key: "do", label: "Do it", signal: null, roles: ["MEMBER"], needed: false }], info: [], after: ["assessment"], roles: ["MEMBER"], ...x });
const START = { captured: 0, classified: 0, reviewed: 1, assigned: 2 } as const, PRICED = { ...START, priced: 5 }, SENT = { ...PRICED, approval_asked: 6, approved: 7, sent: 8 };

describe("the standard process", () => {
  it("has ten stages without problems, known features and pages, and survives being stored", () => {
    expect(STANDARD_STAGES).toHaveLength(10); expect(processProblems(STANDARD_STAGES)).toEqual([]); expect(cleanStages(JSON.parse(JSON.stringify(STANDARD_STAGES)))).toEqual(STANDARD_STAGES);
    const keys = new Set(SYSTEM_FEATURES.map((f) => f.key)); for (const m of Object.values(PROCESS_MODULES)) expect(keys.has(m.feature), m.feature).toBe(true); for (const g of GUIDE_STEPS) if (g.feature) expect(keys.has(g.feature), g.feature).toBe(true);
    for (const s of STANDARD_STAGES) for (const a of s.activities) if (a.signal) expect(PROCESS_SIGNAL_KEYS).toContain(a.signal);
  });
  it("puts vendors beside costing and hands links on when a stage is switched off", () => {
    expect(processRows(STANDARD_STAGES).map((r) => r.map((s) => s.key))).toEqual([["reception"], ["assessment", "assignment"], ["vendors", "costing"], ["approval"], ["submission"], ["response", "outcome"], ["closure"]]);
    expect(links(change("approval", { enabled: false })).get("submission")).toEqual(["vendors", "costing"]); expect(nextStages(STANDARD_STAGES, "reception").map((s) => s.key)).toEqual(["assessment", "assignment"]);
  });
  it("tells every role its duties", () => { expect(dutiesOf(STANDARD_STAGES, "MEMBER").find((d) => d.key === "costing")).toMatchObject({ lead: true, activities: ["Prepare the costing", "Prepare the quotation"] }); expect(dutiesOf(STANDARD_STAGES, "MEMBER").some((d) => d.key === "assignment" && d.lead)).toBe(false); });
});

describe("progress of a bid", () => {
  it("follows the records and nothing else", () => {
    expect(states(facts({ captured: 0 }))).toMatchObject({ reception: "done", assessment: "active", assignment: "active", vendors: "pending", costing: "pending", approval: "pending" });
    expect(states(facts(START))).toMatchObject({ assessment: "done", assignment: "done", vendors: "pending", costing: "active", approval: "pending" });
    expect(states(facts({ ...START, vendor_asked: 3 }))).toMatchObject({ vendors: "active", costing: "active" });
  });
  it("does not wait for vendors nobody asked, but for those that were asked", () => { expect(states(facts(PRICED))).toMatchObject({ vendors: "pending", approval: "active" }); expect(states(facts({ ...PRICED, vendor_asked: 3 }))).toMatchObject({ vendors: "active", approval: "pending" }); });
  it("waits for the approver, shows a return, and closes", () => {
    expect(states(facts({ ...PRICED, approval_asked: 6 })).approval).toBe("waiting"); expect(states(facts(PRICED, { returned: { at: at(7), by: "m", note: "Too cheap" } })).approval).toBe("rejected");
    expect(states(facts(SENT))).toMatchObject({ approval: "done", submission: "done", vendors: "skipped", response: "active", outcome: "active", closure: "pending" });
    const end = run(facts({ ...SENT, decided: 20, closed: 20 }, { closed: true, result: "won" })); expect(end.percent).toBe(100); expect(end.current).toEqual([]); expect(end.stages.find((s) => s.key === "response")!.state).toBe("skipped");
  });
  it("never calls a bid that was cancelled early finished in stages it did not reach", () => { const s = states(facts({ captured: 0, decided: 3, closed: 3 }, { closed: true, result: "cancelled" })); expect(s).toMatchObject({ reception: "done", assignment: "skipped", costing: "skipped", submission: "skipped", closure: "done" }); });
  it("opens costing, approval and submission again after a revision", () => {
    const f = facts(START, { again: ["priced", "approval_asked", "approved", "sent"], round: 2, negotiating: true }); const p = run(f); expect(Object.fromEntries(p.stages.map((s) => [s.key, s.state]))).toMatchObject({ costing: "active", approval: "active", submission: "active", response: "active" }); expect(p.stages.find((s) => s.key === "costing")!.round).toBe(2);
  });
  it("is delayed by the deadline of the bid or the time limit of the stage", () => {
    expect(states(facts(START, { deadline: at(50) }), 40).costing).toBe("active"); expect(states(facts(START, { deadline: at(50) }), 60).costing).toBe("delayed");
    const slow = change("costing", { slaHours: 10 }); expect(states(facts(START), 13, slow).costing).toBe("delayed"); expect(states(facts(START), 11, slow).costing).toBe("active"); expect(run(facts({ ...START, priced: 20 }), 30, slow).stages.find((s) => s.key === "costing")).toMatchObject({ state: "done", late: true, hours: 18 });
  });
  it("shows a bid on hold as blocked", () => { expect(states(facts(START, { onHold: { at: at(3), by: "m", note: "Client asked to wait" } })).costing).toBe("blocked"); });
});

describe("stages confirmed by a person", () => {
  const stages = [...change("costing", { after: ["pilot"] }), hand("pilot", "Pilot", { approval: "ADMIN" })]; const mark = (action: HandMark["action"], h: number, by = "u"): HandMark => ({ stageKey: "pilot", action, at: at(h), by, note: "n" });
  it("needs the approval that is asked for and can be opened again", () => {
    expect(byHand(stages.at(-1)!)).toBe(true); expect(states(facts(START), 9, stages)).toMatchObject({ pilot: "active", costing: "pending" });
    expect(states(facts(START, { marks: [mark("DONE", 3)] }), 9, stages)).toMatchObject({ pilot: "waiting", costing: "pending" }); expect(states(facts(START, { marks: [mark("DONE", 3), mark("REJECTED", 4)] }), 9, stages).pilot).toBe("rejected");
    expect(states(facts(START, { marks: [mark("DONE", 3), mark("APPROVED", 4)] }), 9, stages)).toMatchObject({ pilot: "done", costing: "active" }); expect(states(facts(START, { marks: [mark("DONE", 3), mark("APPROVED", 4), mark("REOPENED", 5)] }), 9, stages).pilot).toBe("active");
    expect(states(facts(START, { marks: [mark("SKIPPED", 3)] }), 9, stages)).toMatchObject({ pilot: "skipped", costing: "active" });
  });
  it("says what is missing, and refuses stages the application records", () => {
    const p = (f: ProcessFacts, s = stages) => run(f, 9, s); expect(confirmProblem(stages, p(facts(START)), "costing")).toMatch(/records of the bid/); expect(confirmProblem(stages, p(facts({ captured: 0 })), "pilot")).toMatch(/First finish/); expect(confirmProblem(stages, p(facts(START)), "pilot")).toBeNull();
    const more = [...stages.slice(0, -1), { ...stages.at(-1)!, info: ["budget" as const] }]; expect(confirmProblem(more, p(facts(START), more), "pilot")).toMatch(/Budget/);
  });
  it("holds the quotation back only where the organisation asks for it", () => { expect(gateProblems(stages, run(facts(PRICED), 9, stages))).toEqual([]); const g = [...stages.slice(0, -1), { ...stages.at(-1)!, gate: true }]; expect(gateProblems(g, run(facts(START), 9, g))).toHaveLength(1); expect(gateProblems(g, run(facts(PRICED), 9, g))).toHaveLength(1); expect(gateProblems(g, run(facts(START, { marks: [mark("DONE", 3), mark("APPROVED", 4)] }), 9, g))).toEqual([]); });
});

describe("checking a changed process", () => {
  it("names circles, missing stages, double names and gates after the approval", () => {
    expect(processProblems(change("reception", { after: ["closure"] })).join()).toMatch(/circle/); expect(processProblems(STANDARD_STAGES.filter((s) => s.key !== "costing")).join()).toMatch(/no longer exists/); expect(processProblems(change("costing", { name: "Client submission" })).join()).toMatch(/Two stages/);
    expect(processProblems(change("submission", { gate: true })).join()).toMatch(/before the approval/); expect(processProblems([...STANDARD_STAGES, hand("late", "Late check", { gate: true, after: ["submission"] })]).join()).toMatch(/only start after the approval/); expect(processProblems(change("costing", { roles: [] })).join()).toMatch(/responsible/);
  });
  it("drops what it does not know", () => { expect(cleanStages([{ key: "a", name: "A", roles: ["BOSS", "ADMIN"], icon: "<svg>", slaHours: -4, activities: [{ key: "x", label: "X", signal: "nope", needed: true }] }, { key: "A B" }, null, { key: "a" }])).toMatchObject([{ key: "a", roles: ["ADMIN"], icon: "flag", slaHours: null, activities: [{ signal: null, needed: false }] }]); });
});

describe("the version a bid follows", () => {
  const v = (id: string, n: number, h: number, scope = WHOLE_COMPANY) => ({ id, workflowId: id[0], number: n, at: at(h), scope }); const it1 = { ...WHOLE_COMPANY, industryKeys: ["it"] }, web = { ...WHOLE_COMPANY, serviceKeys: ["web"] };
  const list: ProcessRef[] = [{ id: "d", isDefault: true, createdAt: at(10), archivedAt: null, versions: [v("d1", 1, 10), v("d2", 2, 20)] }, { id: "i", isDefault: false, createdAt: at(10), archivedAt: null, versions: [v("i1", 1, 10, it1)] }, { id: "w", isDefault: false, createdAt: at(10), archivedAt: at(40), pauses: [{ from: at(25), to: at(30) }], versions: [v("w1", 1, 10, web)] }];
  const of = (h: number, x: object = {}) => processFor(list, { createdAt: at(h), industryKey: "market-research", serviceKeys: [], category: null, ...x }).id;
  it("is the one in force when the bid was created", () => { expect([of(5), of(10), of(15), of(20), of(99)]).toEqual([null, "d1", "d1", "d2", "d2"]); });
  it("prefers the closest workflow and leaves out retired times", () => { expect(of(15, { industryKey: "it" })).toBe("i1"); const b = { industryKey: "it", serviceKeys: ["web"] }; expect([of(15, b), of(27, b), of(31, b), of(41, b)]).toEqual(["w1", "i1", "w1", "i1"]); expect(scopeFit(it1, { createdAt: T0, industryKey: "law", serviceKeys: [], category: null })).toBe(-1); });
});

describe("who reports to whom", () => {
  const p = (id: string, role: OrgPerson["role"], teamId: string | null = null, managedById: string | null = null): OrgPerson => ({ id, role, teamId, managedById });
  it("uses the recorded person, then the team, then the organisation, and never makes a circle", () => {
    const people = [p("s", "SUPER_ADMIN"), p("a", "ADMIN", "t"), p("m", "MEMBER", "t"), p("n", "MEMBER", null), p("r", "MEMBER", null, "a"), p("x", "ADMIN", null, "y"), p("y", "ADMIN", null, "x")]; const l = reportingLines(people, (t) => (t === "t" ? ["a"] : []), "s");
    expect(l.get("s")).toEqual({ to: null, basis: "top" }); expect(l.get("m")).toEqual({ to: "a", basis: "team" }); expect(l.get("n")).toEqual({ to: "s", basis: "organisation" }); expect(l.get("r")).toEqual({ to: "a", basis: "recorded" });
    for (const x of people) { let k: string | null = x.id, n = 0; while (k && n++ < 10) k = l.get(k)!.to; expect(k).toBeNull(); }
  });
});
