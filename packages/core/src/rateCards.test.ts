import { describe, expect, it } from "vitest";
import { detectConflicts, lookupRate, parseRateCsv, resolveRate, type RateLine } from "./rateCards";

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
    const r = parseRateCsv("Country,LOI Min,LOI Max,IR Min,IR Max,CPI\nDE,0,10,50,100,4.50\nFR,0,10,50,100,\"5.25\"\n");
    expect(r.lines).toHaveLength(2);
    expect(r.lines[1]).toMatchObject({ country: "FR", rate: "5.25", loiMax: 10 });
  });
});
