import { describe, expect, it } from "vitest";
import { EMPTY_PAD, padEdit, padNumber, padPress, padReopen, type CalcPad } from "./quickCalcPad";

/** Presses the keys one after the other. */
const keys = (s: string, p: CalcPad = EMPTY_PAD, dec: number | null = null) => s.split(" ").reduce((q, k) => padPress(q, k, dec), p);
const e = (s: string, p?: CalcPad) => keys(s, p).expr;

describe("QuickCalc keys", () => {
  it.each([
    ["1 2 + 8 =", "20"], ["7 - 9 =", "−2"], ["6 * 7 =", "42"], ["7 / 2 =", "3.5"], ["1 . 5 + . 5 =", "2"], ["2 0 0 + 1 0 % =", "220"],
    ["( 2 + 3 ) * 4 =", "20"], ["( 2 + 3 =", "5"], ["2 ^ 1 0 =", "1024"], ["1 7 mod 5 =", "2"], ["5 ² =", "25"], ["9 √ =", "3"], ["√ 9 =", "3"], ["1 + √ 9 =", "4"], ["8 1/x =", "0.125"],
    ["5 ± + 8 =", "3"], ["5 + 3 ± =", "2"], ["5 + 3 ± ± =", "8"], ["5 * - 3 =", "−15"], ["1 / 3 = * 3 =", "1"], ["2 / 3 = ± * 3 =", "−2"], ["1 00 =", "100"],
  ])("%s gives %s", (a, b) => expect(e(a)).toBe(b));
  it.each([
    ["5 + * 3", "5×3"], ["5 mod + 3", "5+3"], ["1 . . 5", "1.5"], [".", "0."], ["+ 5", "5"], ["5 )", "5"], ["( +", "("], ["1 2 ⌫", "1"], ["5 mod ⌫", "5"], ["1 + 2 AC", ""], ["-", "−"], ["- + 5", "−5"], ["5 % 3", "5%3"], ["( 5 + 1 ) ±", "−(5+1)"],["( 5 + 1 ) ± ±", "5+1"], ["( 1 + 2 ) * ( 3 + 4 ) ±", "−((1+2)×(3+4))"],
  ])("%s writes %s", (a, b) => expect(e(a)).toBe(b));
  it("starts afresh with a digit and goes on with an operator after an answer", () => {
    const p = keys("2 + 3 =");
    expect(p).toMatchObject({ done: true, before: "2+3" });
    expect(e("7", p)).toBe("7"); expect(e("+ 1 =", p)).toBe("6"); expect(e("√", p)).toBe("√(5)"); expect(e("AC 4 * ans =", p)).toBe("20"); expect(e("AC * 2 =", p)).toBe("10");
  });
  it("keeps an unfinished calculation when something is wrong", () => {
    expect(keys("5 / 0 =")).toMatchObject({ expr: "5÷0", error: "zero", done: false });
    expect(keys("5 + =")).toMatchObject({ expr: "5+", error: "incomplete" });
    expect(keys("5 + = 3").error).toBeNull();
    expect(keys("=")).toEqual(EMPTY_PAD);
  });
  it("has a memory", () => {
    const p = keys("5 m+ AC 1 0 = m+ AC 3 m-");
    expect(p.memory).toBe("12"); expect(e("AC 2 * mr =", p)).toBe("24"); expect(keys("mc", p).memory).toBeNull();
    expect(e("AC mr * 3 =", keys("AC 1 / 3 = m+"))).toBe("1");
    expect(keys("5 / 0 m+")).toMatchObject({ memory: null, error: "zero" });
  });
  it("rounds only when asked, and goes on with the full number", () => {
    expect(keys("1 0 / 3 =", EMPTY_PAD, 2)).toMatchObject({ expr: "3.33", carry: { text: "3.33" } });
    expect(keys("1 0 / 3 = * 3 =", EMPTY_PAD, 2).expr).toBe("10");
  });
  it("works at the cursor, and tidies pasted text", () => {
    const p = padEdit(EMPTY_PAD, "12+34", 2);
    expect(padPress(p, "9")).toMatchObject({ expr: "129+34", at: 3 }); expect(padPress(p, "⌫").expr).toBe("1+34");
    expect(padEdit(EMPTY_PAD, "₹ 1,250.50 * 2 <script>", 23).expr).toBe("1,250.50 × 2 ".trimEnd() + " ");
    expect(padReopen(EMPTY_PAD, "17 mod 5")).toMatchObject({ expr: "17 mod 5", done: false });
    expect(padNumber(keys("5 +"), { text: "-2", full: "-2" }).expr).toBe("5+(−2)");
  });
  it("does not grow without end", () => expect(padEdit(EMPTY_PAD, "1".repeat(900), 900).expr).toHaveLength(500));
});
