import { describe, expect, it } from "vitest";
import { amountInWords } from "./amountWords";

describe("amounts in words", () => {
  it.each([
    ["9000", "USD", "Nine thousand Dollars"], ["12685.00", "USD", "Twelve thousand six hundred eighty-five Dollars"], ["1", "USD", "One Dollar"], ["0", "EUR", "Zero Euros"],
    ["1200345.05", "USD", "One million two hundred thousand three hundred forty-five Dollars and five Cents"], ["0.01", "GBP", "Zero Pounds and one Penny"], ["19.99", "GBP", "Nineteen Pounds and ninety-nine Pence"],
    ["1250000", "INR", "Twelve lakh fifty thousand Rupees"], ["123456789.5", "INR", "Twelve crore thirty-four lakh fifty-six thousand seven hundred eighty-nine Rupees and fifty Paise"],
    ["12000000000", "INR", "One thousand two hundred crore Rupees"], ["100000", "JPY", "One hundred thousand Japanese Yen"], ["10.125", "KWD", "Ten Kuwaiti Dinars and one hundred twenty-five Fils"],
    ["1000000", "EUR", "One million Euros"], ["-15", "USD", "Minus fifteen Dollars"], ["20.5", "XYZ", "Twenty XYZ and 50/100"], ["999.999", "USD", "One thousand Dollars"], ["abc", "USD", ""],
  ])("%s %s", (a, c, w) => expect(amountInWords(a, c)).toBe(w));
});
