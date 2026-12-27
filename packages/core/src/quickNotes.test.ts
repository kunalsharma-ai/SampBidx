import { describe, expect, it } from "vitest";
import { findNotes, noteSnippet, noteTitle } from "./quickNotes";

const n = (text: string, updatedAt: string, pinned = false) => ({ text, updatedAt, pinned });

describe("Quick Notes", () => {
  it("takes the first line with words as the title", () => {
    expect(noteTitle("\n   \n  Call   Rita \nabout the price")).toBe("Call Rita");
    expect(noteTitle(" \n ")).toBe("");
    expect(noteSnippet("Call Rita\n\nabout the price\non Monday")).toBe("about the price on Monday");
  });
  it("finds every word in any order, without capitals and accents", () => {
    const list = [n("Müller GmbH\nprice until Friday", "2026-01-01"), n("Friday lunch", "2026-01-02"), n("भारत सर्वे", "2026-01-03")];
    expect(findNotes(list, "friday MULLER")).toEqual([list[0]]);
    expect(findNotes(list, "सर्वे")).toEqual([list[2]]);
    expect(findNotes(list, "nothing")).toEqual([]);
  });
  it("puts pinned notes first, then the newest", () => {
    const list = [n("a", "2026-01-01", true), n("b", "2026-01-03"), n("c", "2026-01-02")];
    expect(findNotes(list).map((x) => x.text)).toEqual(["a", "b", "c"]);
    expect(list.map((x) => x.text)).toEqual(["a", "b", "c"]);
  });
  it("shows the line in which the searched word stands", () => {
    expect(noteSnippet("Title\nfirst\nthe budget is 500", "BUDGET")).toBe("the budget is 500");
    expect(noteSnippet(`Title\n${"x ".repeat(60)}budget`, "budget")).toMatch(/^…x .*budget$/);
  });
});
