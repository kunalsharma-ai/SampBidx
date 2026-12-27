import { describe, expect, it } from "vitest";
import { badgeWinners, champions, commissions, creditOn, DEFAULT_FORMULA, formulaProblem, goalReward, incentiveProblem, movement, Performance, perfPeriod, periodsIn, previousPeriod, RateBook, rankCost, ranking, ruleFor, sharesProblem, slabProblem, targetState, type CommissionRuleDef, type Deal, type LedgerItem, type PerfInput, type PeriodStanding } from "./index";

const deal = (id: string, o: Partial<Deal> = {}): Deal => ({ id, ref: `BID-${id}`, title: id, client: { id: `c-${id}`, name: `Client ${id}` }, category: "quantitative", industries: [], teamId: null, state: "won", received: "2026-05-01", submitted: "2026-05-03", decided: "2026-05-10", currency: "INR", estimated: null, quoted: "1000", awarded: "1000", netShare: 1, credits: [{ from: null, shares: [{ ownerId: "a", share: 100 }] }], duplicate: false, ...o });
const pay = (dealId: string, day: string, amount: string, o: Partial<LedgerItem> = {}): LedgerItem => ({ id: `${dealId}-${day}-${o.kind ?? "COLLECTED"}`, dealId, kind: "COLLECTED", day, amount, tax: "0", currency: "INR", reference: null, source: "MANUAL", ...o });
const make = (deals: Deal[], ledger: LedgerItem[] = [], o: Partial<PerfInput> = {}) => new Performance({ deals, ledger, owners: [], rates: new RateBook("INR", [{ currency: "USD", rate: "80", day: "2026-04-01", source: "x" }, { currency: "USD", rate: "90", day: "2026-06-01", source: "x" }], "LATEST", "2026-12-01"), confirmedBasis: "INVOICED", ...o });
const may = { from: "2026-05-01", to: "2026-05-31" }, year = { from: "2026-04-01", to: "2027-03-31" };

describe("credit", () => {
  it("belongs to the owner on the day, and a correction applies from the beginning", () => {
    const spans = [{ from: null, shares: [{ ownerId: "a", share: 100 }] }, { from: "2026-06-01", shares: [{ ownerId: "b", share: 100 }] }];
    expect(creditOn(spans, "2026-05-31")[0].ownerId).toBe("a"); expect(creditOn(spans, "2026-06-01")[0].ownerId).toBe("b"); expect(creditOn([...spans, { from: null, shares: [{ ownerId: "c", share: 100 }] }], "2026-05-01")[0].ownerId).toBe("c"); expect(creditOn([], "2026-01-01")).toEqual([]);
  });
  it("never exceeds 100%", () => { expect(sharesProblem([{ ownerId: "a", share: 60 }, { ownerId: "b", share: 40 }])).toBeNull(); expect(sharesProblem([{ ownerId: "a", share: 60 }, { ownerId: "b", share: 40.01 }])).toMatch(/100%/); expect(sharesProblem([{ ownerId: "a", share: 50 }, { ownerId: "a", share: 50 }])).toMatch(/once/); expect(sharesProblem([])).not.toBeNull(); });
  it("splits amounts and counts so that the people add up to the organisation", () => {
    const p = make([deal("1", { credits: [{ from: null, shares: [{ ownerId: "a", share: 70 }, { ownerId: "b", share: 30 }] }] })]);
    expect(p.value("awarded", may, "a")).toBe(700); expect(p.value("awarded", may, "b")).toBe(300); expect(p.value("awarded", may)).toBe(1000); expect(p.value("won", may, ["a", "b"])).toBe(1);
  });
});

describe("figures", () => {
  it("keeps the kinds of money apart and uses the date of each event", () => {
    const p = make([deal("1")], [pay("1", "2026-06-02", "400"), pay("1", "2026-05-20", "600", { kind: "INVOICED" })]);
    expect(p.value("awarded", may)).toBe(1000); expect(p.value("invoiced", may)).toBe(600); expect(p.value("confirmed", may)).toBe(600); expect(p.value("collected", may)).toBe(0); expect(p.value("collected", year)).toBe(400); expect(p.outstanding(year)).toBe(200);
  });
  it("leaves out duplicates and excluded study types, and counts a new client once", () => {
    const c = { id: "same", name: "Same" }; const p = make([deal("1", { client: c }), deal("2", { client: c, received: "2026-05-09" }), deal("3", { duplicate: true }), deal("4", { category: "other" })], [pay("3", "2026-05-20", "9")], { excluded: ["other"] });
    expect(p.value("received", may)).toBe(2); expect(p.value("new_clients", may)).toBe(1); expect(p.value("collected", may)).toBe(0);
  });
  it("converts with the policy and names a missing rate instead of guessing", () => {
    const usd = deal("1", { currency: "USD" }); expect(make([usd]).value("awarded", may)).toBe(90_000);
    const rates = new RateBook("INR", [{ currency: "USD", rate: "80", day: "2026-04-01", source: "x" }, { currency: "USD", rate: "90", day: "2026-06-01", source: "x" }], "EVENT", "2026-12-01"); expect(make([usd], [], { rates }).value("awarded", may)).toBe(80_000);
    const p = make([deal("2", { currency: "EUR" })]); expect(p.value("awarded", may)).toBe(0); expect([...p.input.rates.missing]).toEqual(["EUR"]);
  });
  it("counts the same money once in a score", () => {
    const p = make([deal("1"), deal("2")], [pay("1", "2026-05-20", "1000", { kind: "INVOICED" }), pay("1", "2026-05-25", "400")]);
    expect(p.scored("collected", ["collected", "awarded"], may, "a")).toBe(400); expect(p.scored("awarded", ["collected", "awarded"], may, "a")).toBe(1600); expect(p.scored("awarded", ["collected", "invoiced", "awarded"], may, "a")).toBe(1000); expect(p.scored("invoiced", ["collected", "invoiced", "awarded"], may, "a")).toBe(600);
  });
});

describe("periods", () => {
  it("follow the financial year", () => { expect(perfPeriod("YEAR", "2026-03-31", 4)).toMatchObject({ key: "FY2025", from: "2025-04-01", to: "2026-03-31", label: "Financial year 2025-26" }); expect(perfPeriod("QUARTER", "2026-05-05")).toMatchObject({ key: "2026-Q2", from: "2026-04-01", to: "2026-06-30" }); expect(previousPeriod(perfPeriod("MONTH", "2026-01-15")).key).toBe("2025-12"); expect(periodsIn("MONTH", "2026-01-31", "2026-03-01").map((p) => p.key)).toEqual(["2026-01", "2026-02", "2026-03"]); });
});

const rule = (o: Partial<CommissionRuleDef> = {}): CommissionRuleDef => ({ id: "r", name: "Rule", version: 1, basis: "COLLECTED", kind: "PERCENT", rate: 5, amount: null, slabs: [], slabMode: "STEP", currency: "INR", period: "MONTH", ownerIds: [], categories: [], minimum: null, withoutTax: true, additive: false, from: "2026-01-01", to: null, ...o });
describe("commission", () => {
  it("is paid on the basis of the rule only, without tax, and adds up", () => {
    const p = make([deal("1"), deal("2")], [pay("1", "2026-05-20", "1180", { tax: "180" }), pay("2", "2026-05-21", "500"), pay("2", "2026-06-21", "100")]); const l = commissions(p, [rule()]);
    expect(l.map((x) => [x.period.key, x.eligible, x.commission])).toEqual([["2026-06", "100.00", "5.00"], ["2026-05", "1500.00", "75.00"]]); expect(commissions(make([deal("1")]), [rule()])).toEqual([]);
  });
  it("uses slabs by step or for the whole amount", () => {
    const p = make([deal("1")], [pay("1", "2026-05-20", "1500")]); const slabs = [{ from: 0, rate: 2 }, { from: 1000, rate: 4 }];
    expect(commissions(p, [rule({ kind: "SLAB", slabs })])[0]).toMatchObject({ commission: "40.00", steps: [{ commission: "20.00" }, { commission: "20.00" }] }); expect(commissions(p, [rule({ kind: "SLAB", slabs, slabMode: "WHOLE" })])[0].commission).toBe("60.00"); expect(slabProblem([{ from: 5, rate: 1 }])).toMatch(/0/);
  });
  it("lets the closest rule win and pays the same business only once", () => {
    const all = rule({ id: "all" }), cat = rule({ id: "cat", categories: ["quantitative"], rate: 6 }), own = rule({ id: "own", ownerIds: ["a"], rate: 7 }); expect(ruleFor([all, cat, own], "a", "quantitative", "2026-05-01")?.id).toBe("own"); expect(ruleFor([all, cat, own], "b", "quantitative", "2026-05-01")?.id).toBe("cat"); expect(ruleFor([all, cat], "b", null, "2026-05-01")?.id).toBe("all");
    const p = make([deal("1")], [pay("1", "2026-05-20", "1000")]); expect(commissions(p, [all, cat, own]).map((x) => x.commission)).toEqual(["70.00"]); expect(commissions(p, [all, rule({ id: "plus", additive: true, rate: 1 })])).toHaveLength(2);
  });
  it("does not reach back before its first day, pays a project once and respects a minimum", () => {
    const p = make([deal("1")], [pay("1", "2026-05-20", "300"), pay("1", "2026-06-20", "700")]); expect(commissions(p, [rule({ from: "2026-06-01" })]).map((x) => x.period.key)).toEqual(["2026-06"]);
    expect(commissions(p, [rule({ kind: "FIXED_DEAL", amount: 50 })]).map((x) => x.commission)).toEqual(["0.00", "50.00"]); expect(commissions(p, [rule({ minimum: 500 })]).map((x) => x.commission)).toEqual(["35.00", "0.00"]);
  });
  it("names a currency without a rate", () => { const p = make([deal("1")], [pay("1", "2026-05-20", "300", { currency: "EUR" })]); expect(commissions(p, [rule()])[0]).toMatchObject({ missing: ["EUR"], commission: "0.00" }); });
});

describe("ranking", () => {
  const by = (id: string, n: number, collected: number, o: Partial<Deal> = {}) => ({ d: deal(`${id}${n}`, { credits: [{ from: null, shares: [{ ownerId: id, share: 100 }] }], ...o }), l: pay(`${id}${n}`, "2026-05-20", String(collected)) });
  const p = () => { const l = [by("a", 1, 900), by("b", 1, 500), by("c", 1, 500), by("d", 1, 0, { state: "lost", awarded: null })]; return make(l.map((x) => x.d), l.map((x) => x.l).filter((x) => x.amount !== "0")); };
  it("shares equal ranks and does not rank people without business", () => { const r = ranking(p(), { board: "revenue", formula: DEFAULT_FORMULA, span: may, ownerIds: ["a", "b", "c", "d", "e"] }); expect(r.map((x) => [x.ownerId, x.rank])).toEqual([["a", 1], ["b", 2], ["c", 2], ["d", null], ["e", null]]); expect(r[1]).toMatchObject({ gap: 400, nextRank: 1, need: { metric: "collected", amount: 400 } }); expect(r[4].why).toMatch(/No business/); });
  it("explains the overall score by its parts, and a missing metric gives its weight away", () => {
    const r = ranking(p(), { board: "overall", formula: DEFAULT_FORMULA, span: may, ownerIds: ["a", "b", "c", "d"] }); expect(r[0]).toMatchObject({ ownerId: "a" }); for (const x of r) expect(x.score).toBeCloseTo(x.parts.reduce((a, y) => a + y.points, 0), 1); expect(r[0].parts.find((x) => x.metric === "conversion")).toMatchObject({ used: 0, points: 0, value: null }); expect(r[0].parts.reduce((a, x) => a + x.used, 0)).toBeCloseTo(100, 0); expect(r.find((x) => x.ownerId === "b")!.need!.amount).toBeGreaterThan(0);
  });
  it("never ranks somebody lower for getting paid", () => {
    const go = (paid: number) => { const l = [by("a", 1, paid), by("b", 1, 500)]; return ranking(make(l.map((x) => x.d), l.map((x) => x.l).filter((x) => x.amount !== "0")), { board: "overall", formula: DEFAULT_FORMULA, span: may, ownerIds: ["a", "b"] }).find((x) => x.ownerId === "a")!; };
    expect(go(0).rank).toBe(2); expect(go(500).rank).toBe(1); expect(go(900)).toMatchObject({ rank: 1, score: 100 }); expect(go(0).score!).toBeLessThan(go(500).score!);
  });
  it("checks weights", () => { expect(formulaProblem(DEFAULT_FORMULA)).toBeNull(); expect(formulaProblem({ ...DEFAULT_FORMULA, overall: { collected: 90 } })).toMatch(/90%/); expect(formulaProblem({ ...DEFAULT_FORMULA, development: { collected: 100 } })).toMatch(/only/); });
  it("describes movements", () => { expect(movement(4, 7)?.text).toBe("Entered the Top 5"); expect(movement(6, 9)?.text).toBe("Moved up 3 places"); expect(movement(3, 4)?.text).toBe("Reached the Top 3"); expect(movement(1, 2)?.text).toBe("Reached Number 1"); expect(movement(2, 1)?.tone).toBe("down"); expect(movement(null, 2)).toBeNull(); });
});

describe("recognition, incentives and targets", () => {
  const st = (ownerId: string, rank: number | null, score: number | null, v: PeriodStanding["values"] = {}, targets = 0): PeriodStanding => ({ ownerId, name: ownerId, ranks: { overall: rank, revenue: rank, development: rank }, score, values: v, targets });
  it("finds champions, ties included, and the most improved", () => { const c = champions([st("a", 1, 80, { collected: 5, new_clients: 2 }), st("b", 2, 60, { collected: 5, new_clients: 0 })], [st("a", 1, 79), st("b", 3, 20)], "collected"); expect(c.filter((x) => x.kind === "revenue")).toHaveLength(2); expect(c.find((x) => x.kind === "improved")).toMatchObject({ ownerId: "b", value: 40 }); expect(c.filter((x) => x.kind === "conversion")).toEqual([]); });
  it("gives badges only for what happened", () => { const now = [st("a", 1, 80, { new_clients: 3 }, 1), st("b", 4, 10)]; expect(badgeWinners({ type: "STREAK", board: "overall", top: 3, periods: 3 }, now, [], [[st("a", 2, 1)]], "collected")).toEqual([]); expect(badgeWinners({ type: "STREAK", board: "overall", top: 3, periods: 3 }, now, [], [[st("a", 2, 1)], [st("a", 3, 1)]], "collected")).toEqual(["a"]); expect(badgeWinners({ type: "VALUE", metric: "opportunity", atLeast: 1 }, now, [], [], "collected")).toEqual([]); expect(badgeWinners({ type: "TARGETS", atLeast: 1 }, now, [], [], "collected")).toEqual(["a"]); });
  it("works out rewards", () => { const tiers = [{ goal: 100, amount: 10, percent: null }, { goal: 200, amount: null, percent: 10 }]; expect(goalReward(tiers, 150)).toMatchObject({ amount: 10, reached: 1, percent: 75 }); expect(goalReward(tiers, 300)).toMatchObject({ amount: 30, next: null }); expect(incentiveProblem({ type: "GOAL", metric: "collected", tiers })).toBeNull(); expect(incentiveProblem({ type: "GOAL", metric: "opportunity", tiers })).toMatch(/verified/); expect(incentiveProblem({ type: "RANK", board: "overall", rewards: [{ from: 1, to: 2, amount: 5 }, { from: 2, to: 3, amount: 1 }] })).toMatch(/overlap/); expect(rankCost([{ from: 1, to: 1, amount: 100 }, { from: 2, to: 5, amount: 10 }])).toBe(140); });
  it("judges targets against the time that has passed", () => { const t = (v: number, day: string) => targetState(v, 100, "2026-05-01", "2026-05-31", day).state; expect(t(100, "2026-05-02")).toBe("ACHIEVED"); expect(t(20, "2026-05-25")).toBe("AT_RISK"); expect(t(80, "2026-05-25")).toBe("ON_TRACK"); expect(t(99, "2026-06-01")).toBe("MISSED"); expect(t(0, "2026-04-01")).toBe("UPCOMING"); });
});
