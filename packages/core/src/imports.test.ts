import { describe, expect, it } from "vitest";
import { guessImportColumns, importFields, importHeaderRow, IMPORT_KINDS, IMPORTS, manyValues } from "./imports";

describe("imports", () => {
  it("recognises the headings of its own templates for every kind", () => {
    for (const k of IMPORT_KINDS) {
      const f = importFields(k, k === "master-data" ? "industries" : undefined), m = guessImportColumns(k, f.map((x) => x.label), "industries");
      expect(IMPORTS[k].maxRows).toBeGreaterThan(0); f.forEach((x, n) => expect(m[x.key], `${k} ${x.key}`).toBe(n));
    }
  });
  it("finds other words for a column and never uses one column twice", () => {
    const m = guessImportColumns("vendors", ["Supplier name", "E-mail", "City", "Something else"]);
    expect(m).toMatchObject({ name: 0, email: 1, city: 2 }); expect(new Set(Object.values(m)).size).toBe(Object.values(m).length);
  });
  it("skips title lines above the headings and splits lists", () => {
    expect(importHeaderRow("vendors", [["Our vendors 2026"], [], ["Company name", "Email", "City"], ["A", "a@a.example", "Pune"]])).toBe(2);
    expect(manyValues("CATI; CAWI, Eye tracking")).toEqual(["CATI", "CAWI", "Eye tracking"]);
  });
});
