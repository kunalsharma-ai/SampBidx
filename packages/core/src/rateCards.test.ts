import { describe, expect, it } from "vitest";
import { detectConflicts, lookupRate, resolveRate, splitCsv, type RateLine } from "./rateCards";
import { parseServiceList } from "./serviceRates";
import { pdfRows } from "./pdfTable";

const lines: RateLine[] = [
  { id: "a", country: "DE", loiMin: 0, loiMax: 10, irMin: 50, irMax: 100, rate: "4.00" },
  { id: "b", country: "DE", loiMin: 11, loiMax: 20, irMin: 50, irMax: 100, rate: "6.00" },
  { id: "c", country: "DE", loiMin: 11, loiMax: 20, irMin: 20, irMax: 49, rate: "9.00" },
  { id: "g", loiMin: 0, loiMax: 30, rate: "12.00" },
];

describe("lookupRate", () => {
  it("matches an exact slab and prefers country lines", () => {
    const m = lookupRate(lines, { country: "DE", loi: 15, ir: 60 });
    expect(m?.line.id).toBe("b");
    expect(m?.estimated).toBe(false);
  });
  it("falls back to a global line", () => {
    expect(lookupRate(lines, { country: "FR", loi: 15 })?.line.id).toBe("g");
  });
  it("returns nothing in exact mode when no slab fits", () => {
    expect(lookupRate([lines[0], lines[1]], { country: "DE", loi: 25, ir: 60 })).toBeNull();
  });
  it("labels nearest slab estimates", () => {
    const m = lookupRate([lines[0], lines[1]], { country: "DE", loi: 25, ir: 60 }, "nearest");
    expect(m?.line.id).toBe("b");
    expect(m?.estimated).toBe(true);
  });
  it("interpolates between slabs", () => {
    const m = lookupRate([{ id: "x", country: "US", loiMin: 0, loiMax: 10, rate: "4" }, { id: "y", country: "US", loiMin: 20, loiMax: 30, rate: "8" }], { country: "US", loi: 15 }, "interpolate");
    expect(m?.rate).toBe("6.0000");
  });
});

describe("resolveRate", () => {
  it("uses the pricing priority", () => {
    const r = resolveRate([
      { id: "m", name: "Master", scope: "MASTER", version: 1, currency: "USD", lines: [{ id: "1", country: "DE", rate: "5" }] },
      { id: "i", name: "Client", scope: "INDIVIDUAL", version: 2, currency: "USD", lines: [{ id: "2", country: "DE", rate: "4.5" }] },
    ], { country: "DE" });
    expect(r?.cardId).toBe("i");
    expect(r?.source).toBe("Client v2");
  });
  it("strict mode never estimates", () => {
    expect(resolveRate([{ id: "m", name: "M", scope: "MASTER", version: 1, currency: "USD", lines: [{ id: "1", country: "DE", loiMin: 0, loiMax: 10, rate: "5" }] }], { country: "DE", loi: 20 }, "strict")).toBeNull();
  });
});

describe("conflicts and import", () => {
  it("detects overlapping slabs", () => {
    expect(detectConflicts([{ id: "a", country: "DE", loiMin: 0, loiMax: 15, rate: "4" }, { id: "b", country: "DE", loiMin: 10, loiMax: 20, rate: "5" }])).toHaveLength(1);
  });
  it("parses CSV with common column names", () => {
    const r = parseServiceList(splitCsv("Country,LOI Min,LOI Max,IR Min,IR Max,CPI\nDE,0,10,50,100,4.50\nFR,0,10,50,100,\"5.25\"\n"), null);
    expect(r.lines).toHaveLength(2);
    expect(r.lines[1]).toMatchObject({ country: "FR", rate: "5.25", loiMax: 10 });
  });
  it("lets a person say what a column means, and shows the headings when no price is found", () => {
    const rows = [["Market", "Tarif", "Old"], ["Germany", "4.50", "3"], ["Atlantis", "5", "3"]];
    const first = parseServiceList(rows, null); expect(first.lines).toEqual([]); expect(first.columns).toEqual([{ head: "Market", as: "country" }, { head: "Tarif", as: null }, { head: "Old", as: null }]);
    const own = parseServiceList(rows, null, { Tarif: "rate", Old: "" }); expect(own.lines).toMatchObject([{ country: "DE", rate: "4.50" }]); expect(own.errors).toHaveLength(1); expect(own.ignored).toEqual([]);
  });
  it("finds the rows and columns of a PDF table from the place of its texts", () => {
    const t = (text: string, x: number, y: number, width = text.length * 5) => ({ text, x, y, width, height: 10 });
    expect(pdfRows([t("Our prices 2027", 20, 760), t("Country", 20, 700), t("LOI", 150, 700), t("Price", 250, 700), t("United", 20, 680), t("Kingdom", 53, 680), t("10-15", 148, 680.5), t("4.50", 252, 680), t("Japan", 20, 660), t("6.00", 252, 660)])).toEqual([["Our prices 2027", "", ""], ["Country", "LOI", "Price"], ["United Kingdom", "10-15", "4.50"], ["Japan", "", "6.00"]]);
  });
});
