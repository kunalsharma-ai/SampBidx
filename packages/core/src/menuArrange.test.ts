import { describe, expect, it } from "vitest";
import { arrangeKeys, sanitizeMenuArrangement, sanitizePreferences } from "./index";

describe("order of the menu", () => {
  it("keeps every name exactly once, whatever was saved", () => {
    expect(arrangeKeys(["a", "b", "c"], null)).toEqual(["a", "b", "c"]);
    expect(arrangeKeys(["a", "b", "c"], ["c", "a", "b"])).toEqual(["c", "a", "b"]);
    expect(arrangeKeys(["a", "b", "c"], ["c", "c", "gone", "a"])).toEqual(["c", "a", "b"]);
  });
  it("places a new entry behind its usual neighbour", () => {
    expect(arrangeKeys(["a", "new", "b", "c"], ["c", "a", "b"])).toEqual(["c", "a", "new", "b"]);
    expect(arrangeKeys(["new", "a", "b"], ["b", "a"])).toEqual(["new", "b", "a"]);
  });
  it("accepts only names", () => {
    expect(sanitizeMenuArrangement({ sections: ["menu.admin", "<b>", 4, "menu.admin"], entries: { "menu.admin": ["menu.tat"], "bad key": ["x"], empty: [] } })).toEqual({ sections: ["menu.admin"], entries: { "menu.admin": ["menu.tat"] } });
    for (const x of [null, "x", {}, { sections: "x" }, { sections: [], entries: [] }]) expect(sanitizeMenuArrangement(x)).toBeNull();
    expect(sanitizePreferences({ menu: { sections: ["menu.admin"], entries: {} } }).menu).toEqual({ sections: ["menu.admin"], entries: {} });
    expect("menu" in sanitizePreferences({})).toBe(false);
  });
});
