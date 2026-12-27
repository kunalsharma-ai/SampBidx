import { describe, expect, it } from "vitest";
import { answerProblems, answerTotals, dueSteps, emptyAnswer, marginOf, priceForMargin, QUOTE_FIELDS, quoteStage, sameQuotes, scoreQuotes, SCORE_WEIGHTS, STANDARD_FORM, STANDARD_REMINDERS, submitProblem, weightsOf, type StageFacts } from "./index";

const needs = [{ country: "GB", sampleSize: 200 }, { country: "DE", sampleSize: 100 }]; const now = new Date("2026-12-27T12:00:00Z"); const at = (h: number) => new Date(+now + h * 3_600_000);
const all = { ...STANDARD_FORM, fields: Object.fromEntries(QUOTE_FIELDS.map((f) => [f.key, "optional" as const])) };
const facts: StageFacts = { requestStatus: "SENT", status: "INVITED", phase: null, sent: true, viewedAt: null, seenAt: null, startedAt: null, draftAt: null, quotes: 0, lastQuoteAt: null, revisionAskedAt: null, evalStatus: null, evalAt: null, dueAt: at(24), cancelled: false, selected: false };

describe("quotation form", () => {
  it("adds prices, charges, discount and tax exactly", () => {
    const a = { ...emptyAnswer(), lines: [{ country: "GB", cpi: "4.1" }, { country: "DE", cpi: "0.3", setupFee: "50" }], fields: { pmCost: "100.10", discount: "10", taxPercent: "20" } };
    expect(answerTotals(a, needs, all)).toMatchObject({ base: "900.00", net: "990.10", tax: "198.02", total: "1188.12" });
  });
  it("asks for what is required and ignores what is switched off", () => {
    const form = { ...all, fields: { ...all.fields, totalDays: "required" as const, discount: "off" as const } }; const a = { ...emptyAnswer(), lines: [{ country: "GB", cpi: "4" }, { country: "DE", cpi: "4" }], fields: { discount: "99999" } };
    expect(answerProblems(a, form, needs, "2026-12-27").map((p) => p.path)).toEqual(["fields.totalDays"]); expect(answerProblems({ ...a, lines: [], fields: { totalDays: "5" } }, form, needs, "2026-12-27").length).toBeGreaterThan(0);
  });
});
describe("status", () => {
  it("follows what really happened", () => {
    expect(quoteStage(facts, now)).toBe("INVITED"); expect(quoteStage({ ...facts, viewedAt: now }, now)).not.toBe("INVITED"); expect(quoteStage({ ...facts, draftAt: now, startedAt: now }, now)).toBe("IN_PROGRESS"); expect(quoteStage({ ...facts, dueAt: at(-1) }, now)).toBe("EXPIRED");
    const q = { ...facts, status: "QUOTED", quotes: 1, lastQuoteAt: at(-2) }; expect(quoteStage({ ...q, revisionAskedAt: at(-1) }, now)).toBe("REVISION_REQUESTED"); expect(quoteStage({ ...q, quotes: 2, revisionAskedAt: at(-3) }, now)).toBe("REVISED"); expect(quoteStage({ ...q, evalStatus: "SHORTLISTED", evalAt: at(-1) }, now)).toBe("SHORTLISTED"); expect(quoteStage({ ...q, selected: true }, now)).toBe("SELECTED");
  });
  it("locks after submission until a revision is asked", () => {
    const f = { requestStatus: "SENT", status: "QUOTED", quotes: 1, revisions: "ON_REQUEST", revisionAskedAt: null as Date | null, lastQuoteAt: at(-2), dueAt: at(2), revisionUntil: null as Date | null, cancelled: false };
    expect(submitProblem(f, now)).toMatch(/locked/i); expect(submitProblem({ ...f, revisionAskedAt: at(-1), revisionUntil: at(1) }, now)).toBeNull(); expect(submitProblem({ ...f, revisionAskedAt: at(-1), revisionUntil: at(-0.5), dueAt: at(-0.5) }, now)).toBeTruthy(); expect(submitProblem({ ...f, quotes: 0, dueAt: at(-1) }, now)).toMatch(/deadline/i);
  });
});
describe("decision help", () => {
  const row = (id: string, net: number | null, x = {}) => ({ id, net, days: 10, need: 300, capacity: 300, feasible: "FULL", quality: null, performance: null, finished: 0, certifications: false, process: false, documents: 0, verified: true, advance: null, marks: {}, ...x }) as Parameters<typeof scoreQuotes>[0][number];
  it("does not simply take the lowest price", () => { const s = scoreQuotes([row("cheap", 900, { feasible: "NO", capacity: 60, days: 40 }), row("good", 1000), row("none", null)], SCORE_WEIGHTS); expect(s.find((x) => x.rank === 1)?.id).toBe("good"); expect(s.find((x) => x.id === "none")?.rank ?? null).toBeNull(); });
  it("falls back to the standard weights", () => { expect(weightsOf({})).toEqual(SCORE_WEIGHTS); expect(weightsOf({ commercial: 500 }).commercial).toBe(100); });
  it("works out margins", () => { expect(marginOf(750, 1000)).toBe(25); expect(marginOf(750, 0)).toBeNull(); expect(priceForMargin(750, 25)).toBe(1000); });
  it("notices the same offer twice", () => { expect(sameQuotes([{ id: "a", net: "1050.00", currency: "USD", days: 9, files: ["x"] }, { id: "b", net: "1050.00", currency: "USD", days: 9, files: ["x"] }, { id: "c", net: "7.00", currency: "USD", days: 1, files: [] }]).map((x) => x.ids)).toEqual([["a", "b"]]); });
  it("reminds step by step", () => { expect(dueSteps(STANDARD_REMINDERS, at(-1), at(200), now)).toEqual([]); expect(dueSteps(STANDARD_REMINDERS, at(-72), at(100), now)).toEqual([{ kind: "AFTER", days: 2 }]); expect(dueSteps({ ...STANDARD_REMINDERS, on: false }, at(-72), at(100), now)).toEqual([]); });
});
