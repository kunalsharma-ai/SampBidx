import { describe, expect, it } from "vitest";
import { classify, DEFAULT_CLIENT_RULES as CR, DEFAULT_SCORE_RULES, DEFAULT_VENDOR_RULES as VR, ruleProblems, settle, partnerScore, type Figures } from "./partnerRules";
import { clientFigures, clientSeries, costIndex, partnerPeriods, vendorFigures, type ClientCase, type VendorRecords } from "./partnerFacts";

const now = new Date("2027-03-10T10:00:00Z"); const ago = (n: number) => new Date(+now - n * 86400_000);
const one = (o: Partial<ClientCase> = {}): ClientCase => ({ receivedAt: ago(30), submittedAt: null, decidedAt: null, closedAt: null, result: null, quoted: null, awarded: null, project: null, ...o });
const won = (d: number, awarded: number, o: Partial<ClientCase> = {}) => one({ receivedAt: ago(d + 20), submittedAt: ago(d + 10), decidedAt: ago(d), result: "won", quoted: awarded, awarded, ...o });
const cls = (l: ClientCase[]) => classify("CLIENT", clientFigures(l, CR, now), CR).key;

describe("client classes", () => {
  it("never turns many requests without an award into a partner", () => {
    const l = Array.from({ length: 20 }, (_, i) => one({ receivedAt: ago(5 + i * 10) })); expect(cls(l)).toBe("active");
    const v = classify("CLIENT", clientFigures(l, CR, now), CR); expect(v.next?.key).toBe("emerging"); expect(v.next?.missing.map((m) => m.metric)).toContain("won");
  });
  it("needs awarded value, repeated awards and recent business for the top classes", () => {
    const old = one({ receivedAt: ago(500) });
    expect(cls([old, ...[10, 40, 80, 120, 200].map((d) => won(d, 60000))])).toBe("platinum");
    expect(cls([old, won(20, 300000)])).toBe("silver"); // one single large project
    expect(cls([old, ...[10, 40, 80].map((d) => won(d, 40000)), one()])).toBe("strategic");
    expect(cls([old, ...[10, 40, 80].map((d) => won(d, 15000))])).toBe("gold");
  });
  it("looks at payments only when payments are recorded", () => {
    const l = [one({ receivedAt: ago(500) }), ...[10, 40, 80, 120, 200].map((d) => won(d, 60000))]; const p = (paid: number, open: number) => ({ at: ago(5), value: 60000, paid, open, updatedAt: ago(1) });
    expect(cls([...l, won(9, 1000, { project: p(9000, 1000) })])).toBe("platinum"); expect(cls([...l, won(9, 1000, { project: p(1000, 9000) })])).toBe("strategic");
  });
  it("knows new, emerging, occasional, dormant and unknown clients", () => {
    expect([cls([one()]), cls([one({ receivedAt: ago(200) }), won(30, 2000)]), cls([one({ receivedAt: ago(700) }), one({ receivedAt: ago(100) })]), cls([one({ receivedAt: ago(400) })]), cls([one({ receivedAt: ago(150) })]), cls([])]).toEqual(["new", "emerging", "occasional", "dormant", "low", null]);
  });
  it("treats a client that was just added as new, and an old entry without records as unknown", () => { const f = (d: number) => classify("CLIENT", clientFigures([], CR, now, ago(d)), CR).key; expect([f(5), f(200)]).toEqual(["new", null]); });
  it("keeps quoted, awarded, confirmed and collected money apart and leaves unknown figures empty", () => {
    const f = clientFigures([one({ submittedAt: ago(9), quoted: 500 }), won(8, 900), won(6, 100, { awarded: null })], CR, now);
    expect(f).toMatchObject({ potentialValue: 500, awardedValue: 900, averageValue: 900, confirmedRevenue: null, invoicedValue: null, collectedValue: null, collectionRate: null, won: 2 });
  });
  it("reads invoices and payments once, also when SampTrek reports the same payment", () => {
    const e = (kind: string, d: number, amount: number) => ({ kind, day: ago(d), amount }); const project = { at: ago(9), value: 900, paid: 400, open: 500, updatedAt: null };
    expect(clientFigures([won(10, 900, { project, ledger: [e("INVOICED", 5, 900), e("COLLECTED", 4, 400), e("COLLECTED", 1, 100)] })], CR, now)).toMatchObject({ invoicedValue: 900, collectedValue: 500, pendingValue: 400, collectionRate: 56 });
    expect(clientFigures([won(10, 900, { project })], CR, now)).toMatchObject({ invoicedValue: null, collectedValue: 400, pendingValue: 500 }); expect(clientFigures([won(10, 900, { ledger: [e("INVOICED", 5, 900)] })], CR, ago(7)).invoicedValue).toBeNull();
  });
  it("gives the figures of an earlier day from the same records", () => { const l = [won(10, 900), one({ receivedAt: ago(100) })]; expect(clientFigures(l, CR, ago(15))).toMatchObject({ requests: 2, won: 0, opportunities: 2, awardedValue: null }); expect(clientFigures(l, CR, ago(50)).requests).toBe(1); });
  it("draws series in months, quarters and years", () => { expect(partnerPeriods("quarter", now).at(-1)!.key).toBe("2027 Q1"); expect(partnerPeriods("month", now)).toHaveLength(12); const s = clientSeries([won(10, 900)], "month", now); expect(s.at(-2)).toMatchObject({ key: "2027-02", won: 1, awarded: 900 }); });
});

const rec = (o: Partial<VendorRecords> = {}): VendorRecords => ({ requests: [], orders: [], evals: [], markedInactive: false, ...o });
const asked = (d: number, h: number | null, cost: number | null = null) => ({ sentAt: ago(d), answeredAt: h === null ? null : new Date(+ago(d) + h * 3600_000), dueAt: ago(d - 5), quotedAt: h === null ? [] : [new Date(+ago(d) + h * 3600_000)], selected: false, closed: false, cost });
const order = (d: number, late = 0) => ({ at: ago(d), dueAt: ago(d - 10), doneAt: ago(d - 10 - late), cancelledAt: null, value: 1000 });
const good = { quality: 5, communication: 5, compliance: 5, feedback: 5 };
const vc = (v: VendorRecords) => { const f = vendorFigures(v, VR, now); const s = partnerScore(f, VR.score); f.score = s.score; return { key: classify("VENDOR", f, VR).key, s, f }; };

describe("vendor score and classes", () => {
  it("gives no score without enough recorded data", () => {
    expect(vc(rec())).toMatchObject({ key: "evaluation", s: { score: null, missing: "records" } });
    const few = vc(rec({ requests: [asked(20, 5, 100), asked(30, 5, 100), asked(40, 5, 100)] })); expect(few.s).toMatchObject({ score: null, missing: "coverage", coverage: 40 });
  });
  it("does not make the cheapest vendor an elite partner", () => { expect(vc(rec({ requests: [200, 220, 240, 20].map((d) => asked(d, 5, 100)) })).key).toBe("competitive"); });
  it("needs quality, delivery and completed projects for elite", () => {
    const requests = [20, 40, 60, 300].map((d) => asked(d, 10, 80)); const orders = [20, 40, 60, 80, 100].map((d) => order(d));
    expect(vc(rec({ requests, orders, evals: [{ at: ago(3), ...good }] })).key).toBe("elite");
    expect(vc(rec({ requests, orders })).key).toBe("preferred"); // quality was never evaluated
    const bad = vc(rec({ requests: requests.map((r) => ({ ...r, answeredAt: null, quotedAt: [], cost: null })), orders: orders.map((_, i) => order(20 + i * 20, 5)), evals: [{ at: ago(3), quality: 1, communication: 1, compliance: 1, feedback: 1 }] })); expect(bad.key).toBe("improve"); expect(bad.s.score).toBeLessThan(50);
  });
  it("counts an overdue open order as late and compares prices only in one currency", () => {
    expect(vendorFigures(rec({ orders: [order(40), { at: ago(30), dueAt: ago(5), doneAt: null, cancelledAt: null, value: 1 }] }), VR, now).delivery).toBe(50);
    expect([...costIndex([{ id: "a", currency: "USD", total: 100 }, { id: "b", currency: "USD", total: 125 }, { id: "c", currency: "EUR", total: 10 }])]).toEqual([["a", 100], ["b", 80]]);
  });
  it("is inactive when a person says so, or after a long silence", () => { expect(vc(rec({ markedInactive: true })).key).toBe("inactive"); expect(vc(rec({ requests: [asked(300, 5)] })).key).toBe("inactive"); expect(vc(rec({ requests: [asked(9, null)] })).key).toBe("evaluation"); });
  it("uses the weights of the organisation", () => { const f: Figures = { requests: 5, quality: 100, delivery: 0 }; expect(partnerScore(f, { ...DEFAULT_SCORE_RULES, minCoverage: 10, weights: { quality: 75, delivery: 25, response: 0, cost: 0, completion: 0, communication: 0 } }).score).toBe(75); });
});

describe("changes of a class", () => {
  const s = (classKey: string | null, o = {}) => ({ classKey, since: ago(90), previousKey: null, pendingKey: null, pendingSince: null, ...o });
  it("moves up at once and down only after the waiting time", () => {
    expect(settle(s("silver"), "gold", CR, now)).toMatchObject({ classKey: "gold", previousKey: "silver", moved: "UP" });
    const wait = settle(s("gold"), "silver", CR, now); expect(wait).toMatchObject({ classKey: "gold", pendingKey: "silver", moved: null });
    expect(settle(s("gold", { pendingKey: "silver", pendingSince: ago(13) }), "silver", CR, now).classKey).toBe("gold"); expect(settle(s("gold", { pendingKey: "silver", pendingSince: ago(15) }), "silver", CR, now)).toMatchObject({ classKey: "silver", moved: "DOWN" });
    expect(settle(s("gold"), "dormant", CR, now).classKey).toBe("dormant"); expect(settle(s("gold"), "silver", CR, now, true).classKey).toBe("silver"); expect(settle(s("gold", { pendingKey: "silver", pendingSince: ago(3) }), "gold", CR, now).pendingKey).toBeNull();
  });
  it("refuses rules that reward requests or low prices alone", () => {
    expect(ruleProblems("CLIENT", CR)).toEqual([]); expect(ruleProblems("VENDOR", VR)).toEqual([]);
    const r = { ...CR, classes: CR.classes.map((x) => (x.key === "platinum" ? { ...x, when: [{ metric: "requests", op: "min" as const, value: 20 }] } : x)) }; expect(ruleProblems("CLIENT", r).join()).toContain("number of requests alone");
    const v = { ...VR, classes: VR.classes.map((x) => (x.key === "elite" ? { ...x, when: [{ metric: "cost", op: "min" as const, value: 99 }] } : x)) }; expect(ruleProblems("VENDOR", v).join()).toContain("low price alone");
    expect(ruleProblems("VENDOR", { ...VR, score: { ...VR.score, weights: { ...VR.score.weights, quality: 30 } } }).join()).toContain("100");
  });
});
