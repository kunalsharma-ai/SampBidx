import { describe, expect, it } from "vitest";
import { calculateCosting, calculateQuote, cardRuleProblems, clientFacingQuote, compareCosting, compareScenarios, costingExceptions, DEFAULT_COST_LIMITS, emptyPlan, matchCard, quoteFigures, rankCards, redactQuote, requestState, type BidFacts, type CardRule, type CostRow, type MatchableCard } from "./index";

const vendorRow = (o: Partial<CostRow> = {}): CostRow => ({ key: "q1:total", label: "Research project", quantity: "1", rate: "100000", source: { type: "VENDOR", inviteId: "i", quoteId: "q1", version: 1, vendorId: "v", vendor: "Hidden Vendor", reference: null, description: "", currency: "INR", rate: "100000", fx: "1" }, ...o });
const cardRow = (key: string, quantity: string, rate: string, o: Partial<CostRow> = {}): CostRow => ({ key, label: key, country: key, quantity, rate, loi: 15, ir: 30, source: { type: "CARD", cardId: "c1", card: "Panel 2027", version: 3, basis: "COST", rule: "LOI 11-15", estimated: false, currency: "USD", rate, fx: "1" }, ...o });
const plan = emptyPlan("VENDOR");

describe("From cost to price", () => {
  it("follows the example of the specification", () => {
    const c = calculateCosting({ currency: "INR", rows: [vendorRow()], plan: { ...plan, expenses: [{ id: "e", kind: "PROJECT_MANAGEMENT", label: "Project management", amount: "10000" }], markup: { type: "markup", value: "20" } } });
    expect([c.base, c.costBase, c.markup.amount, c.price, c.rounding]).toEqual(["100000.00", "110000.00", "22000.00", "132000.00", "0.00"]);
    expect(c.markup.margin).toBe("16.67");
  });
  it("reaches a target margin and adds a fixed markup", () => {
    const m = (type: "margin" | "fixed", value: string) => calculateCosting({ currency: "USD", rows: [vendorRow({ rate: "750" })], plan: { ...plan, markup: { type, value } } });
    expect([m("margin", "25").price, m("margin", "25").markup.margin, m("fixed", "50").price]).toEqual(["1000.00", "25.00", "800.00"]);
    expect(() => m("margin", "100")).toThrow(/below 100/);
  });
  it("spreads expenses, contingency and profit over the lines and shows the rounding", () => {
    const c = calculateCosting({ currency: "USD", rows: [cardRow("US", "300", "7"), cardRow("DE", "333", "9.99")], plan: { ...plan, contingencyPercent: "5", expenses: [{ id: "e", kind: "OVERHEAD", label: "Overheads", amount: "10", percent: true }], markup: { type: "markup", value: "30" } } });
    const q = calculateQuote({ currency: "USD", lines: c.lines });
    expect(q.grandTotal).toBe(c.quoted); expect((Number(c.quoted) - Number(c.price)).toFixed(2)).toBe(c.rounding);
    expect(Math.abs(Number(q.internal.totalCost) - Number(c.costBase))).toBeLessThan(0.02);
  });
  it("knows no profit while a card holds selling prices", () => {
    const row = cardRow("US", "10", "5"); const c = calculateCosting({ currency: "USD", rows: [{ ...row, source: { ...row.source, basis: "SELLING" } as CostRow["source"] }], plan: { ...plan, markup: { type: "markup", value: "0" } } });
    expect(c.costKnown).toBe(false); expect(c.lines[0].unitCost).toBeNull(); expect(c.price).toBe("50.00");
  });
  it("puts everything into one line on request", () => {
    const c = calculateCosting({ currency: "USD", rows: [cardRow("US", "10", "5"), cardRow("DE", "10", "6")], plan: { ...plan, single: true, markup: { type: "markup", value: "10" } }, projectLabel: "Snack study" });
    expect(c.lines).toHaveLength(1); expect(c.lines[0]).toMatchObject({ label: "Snack study", quantity: "1", value: "121" });
  });
});

describe("Rules of a card", () => {
  const rule = (o: Partial<CardRule>): CardRule => ({ id: "r", label: "Rule", kind: "CHARGE", per: "PROJECT", amount: "100", ...o });
  const run = (rules: CardRule[], minimum: string | null = null, fx = "1") => calculateCosting({ currency: "USD", rows: [cardRow("US", "100", "10"), cardRow("DE", "50", "10")], plan: { ...plan, complexity: "HIGH", markup: { type: "markup", value: "0" } }, cards: { c1: { name: "Panel 2027", rules, minimum, fx } } });
  it("charges per unit, country, project and percent", () => {
    expect(run([rule({ per: "UNIT", amount: "1" })]).base).toBe("1650.00"); expect(run([rule({ per: "COUNTRY", amount: "75" })]).base).toBe("1650.00");
    expect(run([rule({ per: "PROJECT", amount: "200" })]).base).toBe("1700.00"); expect(run([rule({ per: "PERCENT", amount: "10", complexity: "HIGH" })]).base).toBe("1650.00");
    expect(run([rule({ per: "PROJECT", amount: "200" })], null, "0.5").base).toBe("1600.00");
  });
  it("applies conditions, volume discounts and the minimum charge", () => {
    expect(run([rule({ kind: "DISCOUNT", per: "PERCENT", amount: "10", qty: { min: 100 } })]).base).toBe("1400.00"); expect(run([rule({ countries: ["FR"] })]).base).toBe("1500.00"); expect(run([rule({ loi: { min: 20 } })]).charges).toHaveLength(0); expect(run([rule({ complexity: "LOW" })]).base).toBe("1500.00");
    const c = run([], "2000"); expect(c.base).toBe("2000.00"); expect(c.charges[0]).toMatchObject({ kind: "MINIMUM", amount: "500.00" });
  });
  it("finds mistakes before a card is approved", () => { expect(cardRuleProblems([rule({ label: "", amount: "x", loi: { min: 9, max: 3 } })])).toHaveLength(3); expect(cardRuleProblems([rule({})])).toEqual([]); });
});

describe("Choosing a card", () => {
  const facts: BidFacts = { country: "US", service: "online", methodology: "Online survey", industries: ["Healthcare"], clientCategory: null, currency: "USD", loi: 15, ir: 30, sample: 500 };
  const card = (id: string, o: Partial<MatchableCard>): MatchableCard => ({ id, name: id, scope: "MASTER", service: null, currency: "USD", ...o });
  it("prefers the client's own card, then the special one, then the priority", () => {
    const list = [card("any", {}), card("health", { match: { industries: ["healthcare"] } }), card("client", { scope: "INDIVIDUAL" }), card("first", { priority: 5 })];
    expect(rankCards(list, facts).map((x) => x.card.id)).toEqual(["client", "health", "first", "any"]);
    expect(rankCards(list, facts, ["industry", "scope"])[0].card.id).toBe("health");
  });
  it("never uses a card that does not fit and names what the bid does not say", () => {
    expect(matchCard(card("x", { match: { countries: ["DE"] } }), facts).fits).toBe(false); expect(matchCard(card("x", { match: { loi: { max: 10 } } }), facts).fits).toBe(false);
    const m = matchCard(card("x", { match: { clientCategories: ["Agency"] } }), facts); expect(m.fits).toBe(false); expect(m.missing).toEqual(["Client category"]);
    expect(matchCard(card("x", { match: { sample: { min: 100, max: 1000 } } }), { ...facts, sample: null }).missing).toEqual(["Sample size"]);
  });
});

describe("Changes by hand, limits and scenarios", () => {
  const input = { currency: "USD", rows: [cardRow("US", "100", "10")], plan: { ...plan, adjustments: [{ key: "US", field: "rate" as const, value: "12", reason: "Hard to reach" }], markup: { type: "markup" as const, value: "10" }, scenarios: [{ id: "a", name: "Careful", markup: { type: "margin" as const, value: "40" } }, { id: "b", name: "Sharp", markup: { type: "markup" as const, value: "5" } }] } };
  it("keeps the original and asks for approval beyond the limit", () => {
    const c = calculateCosting(input); expect(c.rows[0].changed[0]).toMatchObject({ original: "10", value: "12", difference: "2", percent: "20" }); expect(c.base).toBe("1200.00");
    expect(costingExceptions(c, { ...DEFAULT_COST_LIMITS, maxRateChange: "25" }, 5)).toEqual([]); expect(costingExceptions(c, { ...DEFAULT_COST_LIMITS, maxRateChange: "10" }, 5)).toHaveLength(1);
    expect(costingExceptions(c, DEFAULT_COST_LIMITS, 15)[0]).toMatch(/below the minimum of 15%/); expect(costingExceptions(c, { ...DEFAULT_COST_LIMITS, approveChanges: true }, 5)).toHaveLength(1);
  });
  it("compares scenarios and two calculations", () => {
    expect(compareScenarios(input).map((s) => s.price)).toEqual(["2000.00", "1260.00"]);
    const d = compareCosting(calculateCosting({ ...input, plan: { ...input.plan, adjustments: [] } }), calculateCosting(input)); expect(d.rows).toHaveLength(1); expect(d.price.difference).toBe("220.00");
  });
  it("shows the exception to the approver only", () => {
    const q = calculateQuote({ currency: "USD", lines: calculateCosting(input).lines, exceptions: ["US: the rate was changed from 10 to 12"] }); expect(q.warnings.some((w) => w.code === "COSTING_EXCEPTION" && w.requiresApproval)).toBe(true);
    expect(JSON.stringify(redactQuote(q, { viewPurchaseCosts: false, viewMargins: true }))).not.toContain("changed from"); expect(JSON.stringify(clientFacingQuote(q))).not.toMatch(/changed from|unitCost|Hidden Vendor/);
  });
});

describe("Vendor quotations", () => {
  const needs = [{ country: "US", sampleSize: 200 }];
  it("reads items, prices per country and one sum", () => {
    expect(quoteFigures({ lines: [], items: [{ id: "a", service: "Recruitment", country: "US", quantity: "200", unitRate: "4" }, { id: "b", service: "Coding", quantity: "1", unitRate: "300" }], additionalCharges: "100", taxPercent: "10" }, needs)).toMatchObject({ net: "1100.00", additional: "100.00", tax: "120.00", gross: "1320.00" });
    expect(quoteFigures({ lines: [{ country: "US", cpi: "5", setupFee: "50" }] }, needs)).toMatchObject({ net: "1050.00", tax: "0.00" }); expect(quoteFigures({ lines: [{ country: "US" }], totalCost: "900", taxes: "90" }, needs)).toMatchObject({ net: "900.00", gross: "990.00" });
    expect(quoteFigures({ lines: [{ country: "US" }] }, needs)).toBeNull();
  });
  it("takes tax out of prices that include it", () => { expect(quoteFigures({ lines: [], totalCost: "1180", taxPercent: "18", taxIncluded: true }, needs)).toMatchObject({ net: "1000.00", tax: "180.00", gross: "1180.00" }); });
  it("names only what really happened", () => {
    const f = { requestStatus: "SENT", status: "INVITED", email: "a@b.example", mail: "SENT", sent: true, viewed: false, quotes: 0, dueAt: new Date(Date.now() + 1e8), cancelled: false };
    expect(requestState(f)).toBe("SENT"); expect(requestState({ ...f, mail: "DELIVERED" })).toBe("DELIVERED"); expect(requestState({ ...f, viewed: true })).toBe("AWAITING"); expect(requestState({ ...f, dueAt: new Date(0) })).toBe("OVERDUE"); expect(requestState({ ...f, quotes: 1, status: "QUOTED" })).toBe("QUOTED"); expect(requestState({ ...f, quotes: 2, status: "QUOTED" })).toBe("REVISED");
    expect(requestState({ ...f, quotes: 1, phase: "CLARIFICATION" })).toBe("CLARIFICATION"); expect(requestState({ ...f, status: "SELECTED", quotes: 1 })).toBe("ACCEPTED"); expect(requestState({ ...f, status: "DECLINED" })).toBe("WITHDRAWN"); expect(requestState({ ...f, sent: false, mail: null, requestStatus: "DRAFT" })).toBe("READY"); expect(requestState({ ...f, sent: false, mail: "FAILED" })).toBe("FAILED"); expect(requestState({ ...f, cancelled: true })).toBe("CANCELLED");
  });
  it("keeps the price exact and lets documents show unit times quantity equal to the total", () => {
    const q = calculateQuote({ currency: "USD", lines: [{ id: "a", label: "Germany", quantity: "300", method: "manual", value: "10.68", fromCosting: true, total: "3203.18" }, { id: "b", label: "Other", quantity: "3", method: "manual", value: "10.68", total: "99" }] });
    expect(q.lines[0]).toMatchObject({ unitPrice: "10.67727", lineTotal: "3203.18" }); expect(q.lines[1]).toMatchObject({ unitPrice: "10.68", lineTotal: "32.04" });
  });
});
