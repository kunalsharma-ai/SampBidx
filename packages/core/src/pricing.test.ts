import { describe, it, expect } from "vitest";
import { calculateQuote, redactQuote, clientFacingQuote, unitPriceFor, PricingError, readFeasibility, withFeasibility } from "./pricing";
import Decimal from "decimal.js";

describe("pricing engine", () => {
  it("distinguishes markup from gross margin", () => {
    expect(unitPriceFor("markup", new Decimal(25), new Decimal(100)).toString()).toBe("125");
    expect(unitPriceFor("margin", new Decimal(20), new Decimal(100)).toString()).toBe("125");
    expect(unitPriceFor("margin", new Decimal(25), new Decimal(4)).toFixed(2)).toBe("5.33");
  });

  it("calculates totals with exact decimals, discounts, minimum charge and tax", () => {
    const r = calculateQuote({
      currency: "USD",
      lines: [
        { label: "UK n=500", quantity: 500, unitCost: "3.10", method: "markup", value: 50, component: "quantitative", country: "GB" },
        { label: "DE n=300", quantity: 300, unitCost: "4.00", method: "manual", value: "6.10", component: "quantitative", country: "DE" },
      ],
      discounts: [{ label: "Loyalty", type: "percent", value: 5 }],
      charges: [{ label: "Programming", amount: "250.00" }],
      taxes: [{ label: "VAT", rate: 20 }],
    });
    // 3.10*1.5 = 4.65 x500 = 2325 ; 6.10x300 = 1830 ; subtotal 4155
    expect(r.subtotal).toBe("4155.00");
    expect(r.discountTotal).toBe("207.75");
    expect(r.discountedSubtotal).toBe("3947.25");
    expect(r.taxableBase).toBe("4197.25");
    expect(r.taxTotal).toBe("839.45");
    expect(r.grandTotal).toBe("5036.70");
    expect(r.internal.totalCost).toBe("2750.00");
    expect(r.internal.grossProfit).toBe("1447.25");
  });

  it("avoids floating point errors", () => {
    const r = calculateQuote({ currency: "USD", lines: [{ label: "a", quantity: 3, method: "manual", value: "0.1" }, { label: "b", quantity: 1, method: "manual", value: "0.2" }] });
    expect(r.grandTotal).toBe("0.50");
  });

  it("applies the minimum project charge", () => {
    const r = calculateQuote({ currency: "EUR", lines: [{ label: "x", quantity: 10, unitCost: 1, method: "markup", value: 100 }], minimumCharge: 500 });
    expect(r.minimumChargeAdjustment).toBe("480.00");
    expect(r.grandTotal).toBe("500.00");
    expect(r.warnings.map((w) => w.code)).toContain("MINIMUM_CHARGE_APPLIED");
  });

  it("warns on below-cost, low margin, excessive discount and estimates", () => {
    const r = calculateQuote({
      currency: "USD",
      lines: [{ label: "x", quantity: 10, unitCost: 10, method: "manual", value: 9, estimated: true }],
      discounts: [{ label: "big", type: "percent", value: 30 }],
      minMarginPercent: 20,
      maxDiscountPercent: 15,
    });
    const codes = r.warnings.map((w) => w.code);
    expect(codes).toEqual(expect.arrayContaining(["BELOW_COST", "EXCESSIVE_DISCOUNT", "ESTIMATED_PRICE", "LOW_MARGIN"]));
    expect(r.warnings.filter((w) => w.requiresApproval).length).toBeGreaterThan(0);
  });

  it("uses currency precision", () => {
    const r = calculateQuote({ currency: "JPY", lines: [{ label: "x", quantity: 3, method: "manual", value: "333.6" }] });
    expect(r.grandTotal).toBe("1002");
  });

  it("separates mixed-method component totals and component discounts", () => {
    const r = calculateQuote({
      currency: "USD",
      lines: [
        { label: "Quant", quantity: 100, method: "manual", value: 10, component: "quantitative" },
        { label: "Qual", quantity: 4, method: "manual", value: 500, component: "qualitative" },
      ],
      discounts: [{ label: "Qual only", type: "percent", value: 10, component: "qualitative" }],
    });
    const qual = r.components.find((c) => c.component === "qualitative")!;
    const quant = r.components.find((c) => c.component === "quantitative")!;
    expect(qual.discount).toBe("200.00");
    expect(quant.discount).toBe("0.00");
    expect(r.grandTotal).toBe("2800.00");
  });

  it("redacts costs and margins for unauthorized users", () => {
    const r = calculateQuote({ currency: "USD", lines: [{ label: "x", quantity: 1, unitCost: 5, method: "markup", value: 10 }] });
    const red = redactQuote(r, { viewPurchaseCosts: false, viewMargins: false });
    expect(red.internal).toEqual({ totalCost: null, grossProfit: null, grossMarginPercent: null, markupPercent: null });
    expect(red.lines[0].unitCost).toBeNull();
    expect(JSON.stringify(clientFacingQuote(r))).not.toMatch(/cost|margin|profit/i);
  });

  it("rejects invalid input", () => {
    expect(() => calculateQuote({ currency: "USD", lines: [] })).toThrow(PricingError);
    expect(() => calculateQuote({ currency: "USD", lines: [{ label: "x", quantity: 1, method: "margin", value: 100, unitCost: 1 }] })).toThrow(/below 100/);
    expect(() => calculateQuote({ currency: "USD", lines: [{ label: "x", quantity: 1, method: "markup", value: 10 }] })).toThrow(/unit cost/);
  });
});

describe("project minimum fee, advance payment and feasibility", () => {
  const line = (country: string, quantity: number, value: string, more: object = {}) => ({ label: country, country, quantity, method: "manual" as const, value, component: "quantitative" as const, ...more });
  const two = { currency: "INR", lines: [line("IN", 100, "10"), line("DE", 100, "90")], discounts: [{ label: "Volume", type: "percent" as const, value: 10 }] };

  it("applies the fee once to the whole project, after discounts", () => {
    const r = calculateQuote({ ...two, minimumCharge: "10000", taxes: [{ label: "CGST", rate: 9 }, { label: "SGST", rate: 9 }] });
    expect(r.minimumChargeAdjustment).toBe("1000.00"); // 10000 - 9000
    expect(r.taxTotal).toBe("1800.00");
    expect(r.grandTotal).toBe("11800.00");
    expect(r.countryTopUps).toBeUndefined();
  });

  it("applies the fee to each country on its own share after discounts", () => {
    const r = calculateQuote({ ...two, minimumCharge: "2000", minimumPer: "country", charges: [{ label: "Project setup fee", amount: "300" }] });
    // India 900 is raised to 2000 ; Germany 8100 stays
    expect(r.countryTopUps).toEqual([{ country: "IN", amount: "1100.00" }]);
    expect(r.grandTotal).toBe("10400.00");
    expect(clientFacingQuote(r).countryTopUps).toEqual(r.countryTopUps);
  });

  it("lets one country have its own fee and ignores the ones without any", () => {
    const r = calculateQuote({ ...two, minimumPer: "country", countryMinimums: { DE: "9000" } });
    expect(r.countryTopUps).toEqual([{ country: "DE", amount: "900.00" }]);
  });

  it("counts a passed country as zero, with no fee, cost warning or price needed", () => {
    for (const feasibility of ["Pass", "0"]) {
      const r = calculateQuote({ ...two, discounts: [], lines: [line("IN", 100, "10", { unitCost: "5" }), line("DE", 100, "40", { method: "markup", unitCost: null, feasibility })], minimumCharge: "2000", minimumPer: "country" });
      expect(r.lines[1]).toMatchObject({ quantity: "0", lineTotal: "0.00", feasibility });
      expect(r.countryTopUps).toEqual([{ country: "IN", amount: "1000.00" }]);
      expect(r.grandTotal).toBe("2000.00");
      expect(r.warnings.map((w) => w.code)).toEqual(["MINIMUM_CHARGE_APPLIED"]);
      expect(r.internal.totalCost).toBe("500.00");
    }
    expect(calculateQuote({ ...two, lines: two.lines.map((l) => ({ ...l, feasibility: "Pass" })), minimumCharge: "5000" }).grandTotal).toBe("0.00");
  });

  it("prices best efforts and a feasibility number on the full sample", () => {
    const r = calculateQuote({ ...two, discounts: [], lines: [line("IN", 100, "10", { feasibility: "Best efforts" }), line("DE", 100, "90", { feasibility: "50" })] });
    expect(r.grandTotal).toBe("10000.00");
    expect(clientFacingQuote(r).lines[0].feasibility).toBe("Best efforts");
  });

  it("reads what people type as feasibility", () => {
    expect(["best effort", "BEST EFFORTS", "best-efforts", "pass", "PASS", "1,200", 0, "", null, "maybe", -5].map(readFeasibility)).toEqual(["Best efforts", "Best efforts", "Best efforts", "Pass", "Pass", "1200", "0", null, null, null, null]);
    expect(withFeasibility([line("IN", 1, "1", { feasibility: "Pass" }), line("DE", 1, "1")], [{ country: "DE", values: { feasibility: "pass" } }])).toEqual([line("IN", 1, "1"), line("DE", 1, "1", { feasibility: "Pass" })]);
  });

  it("splits the grand total into advance payment and balance", () => {
    const r = calculateQuote({ ...two, charges: [{ label: "Odd", amount: "0.01" }], advance: { type: "percent", value: 50 } });
    expect(r.grandTotal).toBe("9000.01");
    expect(new Decimal(r.advance!.amount).add(r.advance!.balance).toFixed(2)).toBe(r.grandTotal);
    expect(calculateQuote({ ...two, advance: { type: "fixed", value: 2500 } }).advance).toEqual({ percent: null, amount: "2500.00", balance: "6500.00" });
    expect(clientFacingQuote(r).advance).toEqual(r.advance);
    expect(calculateQuote({ ...two, advance: { type: "percent", value: 0 } }).advance).toBeNull();
    expect(() => calculateQuote({ ...two, advance: { type: "percent", value: 101 } })).toThrow(PricingError);
    const most = calculateQuote({ ...two, advance: { type: "fixed", value: 99999 } });
    expect(most.advance).toEqual({ percent: null, amount: "9000.00", balance: "0.00" });
    expect(most.warnings.map((w) => w.code)).toContain("ADVANCE_LIMITED");
  });
});
