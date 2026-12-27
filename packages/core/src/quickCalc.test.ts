import { describe, expect, it } from "vitest";
import { calcGrouped, calcRound, calcTool, calculate, closeBrackets, sanitizeCalcSettings } from "./quickCalc";

const v = (s: string) => { const r = calculate(s); return r.ok ? r.text : `!${r.error}`; };
const rows = (r: ReturnType<typeof calcTool>) => (r.ok ? Object.fromEntries(r.rows.map((x) => [x.group ? `${x.group}.${x.key}` : x.key, x.value])) : `!${r.error}:${r.field}`);

describe("QuickCalc engine", () => {
  it.each([
    ["12+8", "20"], ["5-9", "-4"], ["6×7", "42"], ["7÷2", "3.5"], ["0.1+0.2", "0.3"], ["1.005*1000", "1005"], [".5+5.", "5.5"], ["1.10-1", "0.1"],
    ["2+3*4", "14"], ["(2+3)*4", "20"], ["((1+2)*(3+4))^2", "441"], ["20-5-3", "12"], ["100/10/2", "5"], ["6÷2(1+2)", "9"], ["2(3)(4)", "24"], ["(2)3", "6"],
    ["-5+3", "-2"], ["5*-3", "-15"], ["5--3", "8"], ["-(2+3)", "-5"], ["-2^2", "-4"], ["(-2)^2", "4"], ["(-2)²", "4"], ["-2²", "-4"],
    ["2^10", "1024"], ["2^3^2", "512"], ["2^-2", "0.25"], ["9^0.5", "3"], ["2**3", "8"], ["√9", "3"], ["√(16+9)", "5"], ["sqrt 81", "9"], ["2√9", "6"], ["√2²", "2"],
    ["17 mod 5", "2"], ["-7 mod 3", "2"], ["5.5 mod 2", "1.5"], ["10 mod 5", "0"],
    ["10%", "0.1"], ["200+10%", "220"], ["200-10%", "180"], ["200*10%", "20"], ["200÷10%", "2000"], ["100+50+10%", "165"], ["(100+18%)-10%", "106.2"], ["-10%", "-0.1"], ["100+18%*2", "100.36"],
    ["1,234,567+1", "1234568"], ["12,34,567+1", "1234568"], ["₹ 1,000.50 + $2", "1002.5"], ["1.5e3+1", "1501"],
    ["99999999999999999999+1", "100000000000000000000"], ["123456789.123456789*10", "1234567891.23456789"],
    ["1/3", "0.3333333333333333"], ["2/3", "0.6666666666666667"], ["1/3*3", "1"], ["√2*√2", "2"], ["(2+3", "5"], ["0-0", "0"], ["-0", "0"], ["1/8", "0.125"],
  ])("%s = %s", (a, b) => expect(v(a)).toBe(b));

  it.each([
    ["5/0", "zero"], ["5 mod 0", "zero"], ["0^-1", "zero"], ["1/(2-2)", "zero"], ["√-4", "root"], ["√(0-4)", "root"], ["(-8)^0.5", "root"],
    ["", "empty"], ["  ", "empty"], ["5+", "incomplete"], ["*5", "incomplete"], ["()", "incomplete"], ["5+*3", "incomplete"], ["5)", "brackets"], ["(2+3))", "brackets"],
    ["1.2.3", "number"], ["1,5", "comma"], ["1,50", "comma"], ["1,2345", "comma"], ["5 5", "invalid"], ["10%3", "percent"], ["abc", "invalid"], ["alert(1)", "invalid"], ["constructor", "invalid"],
    ["9^9^9^9", "large"], ["10^5000", "large"], ["1".repeat(501), "long"], ["(".repeat(200) + "1", "long"], ["-".repeat(300) + "1", "long"],
  ])("%s is refused: %s", (a, b) => expect(v(a)).toBe(`!${b}`));

  it("keeps the full precision behind a rounded number", () => {
    const third = calculate("1/3"); if (!third.ok) throw new Error();
    expect(third.exact).toBe(false);
    expect(v(`${third.text}*3`)).not.toBe("1");
    expect(calculate(`${third.text}*3`, third)).toMatchObject({ text: "1" });
    const minus = calculate("-2/3"); if (!minus.ok) throw new Error();
    expect(calculate(`${minus.text}*3`, minus)).toMatchObject({ text: "-2" });
  });
  it("answers long expressions quickly", () => {
    const t = Date.now();
    expect(v(Array(250).fill("1").join("+"))).toBe("250");
    calculate("1.0000001^999999.5"); calculate("9999999999^9999999999");
    expect(Date.now() - t).toBeLessThan(500);
  });
  it("shows very large and very small numbers with an exponent it can read again", () => {
    expect(v("10^30")).toBe("1e+30");
    expect(v("1e+30/10^29")).toBe("10");
    expect(calcGrouped("1.5e+30")).toBe("1.5 × 10^30");
  });
  it("groups and rounds for reading", () => {
    expect(calcGrouped("1234567.891")).toBe("1,234,567.891");
    expect(calcGrouped("-1234567.5", "indian")).toBe("−12,34,567.5");
    expect(calcGrouped("999", "indian")).toBe("999");
    expect(calcGrouped("100000", "indian")).toBe("1,00,000");
    expect(calcGrouped("2.5", "western", 2)).toBe("2.50");
    expect(calcRound("1.005", 2)).toBe("1.01"); expect(calcRound("-2.5", 0)).toBe("-3"); expect(calcRound("0.3333333333333333", null)).toBe("0.3333333333333333");
    expect(closeBrackets("((1+2)*3")).toBe("((1+2)*3)");
  });
});

describe("QuickCalc business tools", () => {
  it("works out percentages", () => {
    expect(rows(calcTool("percent", "of", { pct: "18%", amount: "1000" }))).toEqual({ result: "180.00", plus: "1180.00", less: "820.00" });
    expect(rows(calcTool("percent", "share", { part: "45", whole: "60" }))).toEqual({ share: "75.00" });
    expect(rows(calcTool("percent", "change", { from: "80", to: "100" }))).toEqual({ change: "25.00", difference: "20.00" });
  });
  it("works out discount, profit, margin and markup", () => {
    expect(rows(calcTool("discount", "main", { price: "2,499", pct: "15" }))).toEqual({ final: "2124.15", saved: "374.85" });
    expect(rows(calcTool("profit", "main", { cost: "800", sell: "1000" }))).toEqual({ profit: "200.00", margin: "20.00", markup: "25.00" });
    expect(rows(calcTool("profit", "main", { cost: "1000", sell: "800" }))).toEqual({ loss: "200.00", margin: "-25.00", markup: "-20.00" });
    expect(rows(calcTool("margin", "main", { cost: "800", pct: "20" }))).toEqual({ sell: "1000.00", profit: "200.00", markup: "25.00" });
    expect(rows(calcTool("markup", "main", { cost: "800", pct: "25" }))).toEqual({ sell: "1000.00", profit: "200.00", margin: "20.00" });
    expect(rows(calcTool("margin", "main", { cost: "800", pct: "100" }))).toBe("!margin:pct");
  });
  it("adds GST and takes it out, and the parts add up", () => {
    expect(rows(calcTool("gst", "main", { amount: "1180", pct: "18" }))).toEqual({
      "added.total": "1392.40", "added.tax": "212.40", "added.cgst": "106.20", "added.sgst": "106.20",
      "included.base": "1000.00", "included.tax": "180.00", "included.cgst": "90.00", "included.sgst": "90.00",
    });
    const odd = rows(calcTool("gst", "main", { amount: "100.10", pct: "5" })) as Record<string, string>;
    expect(odd["added.tax"]).toBe("5.01"); expect(Number(odd["added.cgst"]) + Number(odd["added.sgst"])).toBeCloseTo(5.01, 10);
    expect(rows(calcTool("tax", "main", { amount: "120", pct: "20" }))).toMatchObject({ "included.base": "100.00", "included.tax": "20.00" });
  });
  it("works out currency, revenue, commission and target", () => {
    expect(rows(calcTool("currency", "main", { amount: "1000", rate: "83.25" }))).toEqual({ converted: "83250.00", inverse: "0.012012012" });
    expect(rows(calcTool("revenue", "main", { before: "200000", after: "250000" }))).toEqual({ difference: "50000.00", change: "25.00" });
    expect(rows(calcTool("commission", "main", { amount: "50,000", pct: "7.5" }))).toEqual({ commission: "3750.00", after: "46250.00" });
    expect(rows(calcTool("target", "main", { target: "100000", achieved: "85000" }))).toEqual({ achievement: "85.00", remaining: "15000.00" });
    expect(rows(calcTool("target", "main", { target: "100", achieved: "120" }))).toEqual({ achievement: "120.00", above: "20.00" });
  });
  it("takes expressions, and says which field is missing or wrong", () => {
    expect(rows(calcTool("commission", "main", { amount: "1200*3", pct: "10" }))).toMatchObject({ commission: "360.00" });
    expect(rows(calcTool("discount", "main", { price: "", pct: "5" }))).toBe("!missing:price");
    expect(rows(calcTool("percent", "share", { part: "5", whole: "0" }))).toBe("!zero:whole");
    expect(rows(calcTool("currency", "main", { amount: "5", rate: "abc" }))).toBe("!invalid:rate");
  });
  it("accepts only known settings", () => {
    expect(sanitizeCalcSettings({ layout: "huge", decimals: 9, keepHistory: false, mode: "dark" })).toEqual({ keepHistory: false, layout: "compact", mode: "dark", colours: "quickcalc", decimals: null, grouping: "western" });
  });
});
