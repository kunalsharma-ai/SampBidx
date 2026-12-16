import { describe, it, expect } from "vitest";
import { calculateQuote, redactQuote, clientFacingQuote, unitPriceFor, PricingError } from "./pricing";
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
