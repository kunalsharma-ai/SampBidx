import { describe, expect, it } from "vitest";
import { deletePhrase, isRecordKind, mergeImpact, phraseMatches } from "./records";

describe("records", () => {
  it("asks for the name of one record and for the number of several", () => {
    expect(deletePhrase("client", ["  Helix   Insights "])).toBe("Helix Insights");
    expect(deletePhrase("vendor", ["a", "b"])).toBe("delete 2 vendors");
    expect(phraseMatches(" helix  insights", "Helix Insights")).toBe(true);
    expect(phraseMatches("helix", "Helix Insights")).toBe(false);
    expect(phraseMatches("", "Helix Insights")).toBe(false);
  });
  it("adds up the impact of several records", () => {
    expect(mergeImpact([{ removed: [{ what: "bids", count: 2 }], kept: [], notes: ["x"] }, { removed: [{ what: "bids", count: 1 }], kept: [{ what: "e-mails", count: 4 }], notes: ["x"] }])).toEqual({ removed: [{ what: "bids", count: 3 }], kept: [{ what: "e-mails", count: 4 }], notes: ["x"] });
  });
  it("knows its kinds only", () => { expect(isRecordKind("client")).toBe(true); expect(isRecordKind("constructor")).toBe(false); });
});
