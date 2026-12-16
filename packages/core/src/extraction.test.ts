import { describe, it, expect } from "vitest";
import { extractRfq } from "./extraction";

describe("RFQ extraction", () => {
  it("extracts core specs with sources and never invents missing values", () => {
    const r = extractRfq(`Hi team, please quote an online survey (CAWI) in UK, Germany and France.
n=500 per market, LOI 15 min, IR 30%. Target audience: adults 18-65 who bought a car in the last year.
Mobile and desktop. Deadline: 2026-12-20.`);
    expect(r.sampleSize?.value).toBe(500);
    expect(r.loiMinutes?.value).toBe(15);
    expect(r.incidenceRate?.value).toBe(30);
    expect(r.countries.map((c) => c.value).sort()).toEqual(["DE", "FR", "GB"]);
    expect(r.ageRange?.value).toBe("18-65");
    expect(r.category?.value).toBe("quantitative");
    expect(r.deadline?.value).toBe("2026-12-20");
    expect(r.devices.map((d) => d.value)).toEqual(["mobile", "desktop"]);
    expect(r.sampleSize?.source).toContain("n=500");
    expect(r.budget).toBeUndefined();
    expect(r.missing).toEqual([]);
  });
  it("flags conflicts and missing information", () => {
    const r = extractRfq("We need 10 IDIs and 2 focus groups. LOI 20 min, later LOI 25 minutes.");
    expect(r.category?.value).toBe("qualitative");
    expect(r.conflicts.join()).toMatch(/LOI/);
    expect(r.missing).toEqual(expect.arrayContaining(["countries", "IR"]));
  });
  it("expands country groups", () => {
    const r = extractRfq("Markets: EU5 and DACH, n=200");
    expect(r.countries.map((c) => c.value)).toEqual(expect.arrayContaining(["GB", "DE", "FR", "IT", "ES", "AT", "CH"]));
  });
  it("handles empty input", () => {
    expect(extractRfq("").missing.length).toBeGreaterThan(0);
  });
});
