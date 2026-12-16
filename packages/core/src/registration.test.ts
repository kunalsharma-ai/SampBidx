import { describe, expect, it } from "vitest";
import { checkRegistration, clampGreetingSeconds, fullName, greetingFirstName, greetingWord, resolveFieldRules, sanitizeFieldRules, REGISTRATION_FIELDS } from "./index";

describe("welcome greeting", () => {
  it("picks the greeting from the local hour", () => {
    expect(greetingWord(5)).toBe("Good morning");
    expect(greetingWord(11)).toBe("Good morning");
    expect(greetingWord(12)).toBe("Good afternoon");
    expect(greetingWord(16)).toBe("Good afternoon");
    expect(greetingWord(17)).toBe("Good evening");
    expect(greetingWord(21)).toBe("Good evening");
    expect(greetingWord(22)).toBe("Welcome back");
    expect(greetingWord(3)).toBe("Welcome back");
  });
  it("uses the real first name and never a placeholder", () => {
    expect(greetingFirstName({ name: "Priya Raman", email: "priya@x.example" })).toBe("Priya");
    expect(greetingFirstName({ name: "  Arjun  ", email: "a@x.example" })).toBe("Arjun");
    for (const name of ["", "   ", "Platform Owner", "admin", "Administrator", "undefined", "null", "user", "bids@frequentresearch.com"]) expect(greetingFirstName({ name, email: "bids@frequentresearch.com" })).toBeNull();
    expect(greetingFirstName({ name: "a@b.example", email: "a@b.example" })).toBeNull();
    expect(greetingFirstName(undefined)).toBeNull();
    expect(greetingFirstName({ name: null })).toBeNull();
  });
  it("keeps the duration between 1.5 and 10 seconds", () => {
    expect(clampGreetingSeconds(4)).toBe(4);
    expect(clampGreetingSeconds(0)).toBe(1.5);
    expect(clampGreetingSeconds(99)).toBe(10);
    expect(clampGreetingSeconds("abc")).toBe(4);
  });
});

describe("sign-up field rules", () => {
  it("locked fields always stay required", () => {
    const r = resolveFieldRules({ firstName: "hidden", email: "optional", terms: "hidden", mobile: "hidden" });
    expect(r.firstName).toBe("required");
    expect(r.email).toBe("required");
    expect(r.terms).toBe("required");
    expect(r.mobile).toBe("hidden");
  });
  it("sanitising drops unknown keys, bad values and locked fields", () => {
    const s = sanitizeFieldRules({ firstName: "hidden", city: "required", bogus: "required", mobile: "maybe" });
    expect(s).toEqual({ city: "required" });
  });
  it("validates values and reports each problem by field", () => {
    const rules = resolveFieldRules({});
    const bad = checkRegistration({ firstName: "Daniel", email: "not-an-email", mobile: "abc", terms: false }, rules);
    const paths = bad.problems.map((p) => p.path);
    expect(paths).toContain("lastName");
    expect(paths).toContain("email");
    expect(paths).toContain("terms");
    expect(paths).toContain("privacy");
    const required = REGISTRATION_FIELDS.filter((f) => rules[f.key] === "required").map((f) => f.key);
    const good: Record<string, string | boolean> = { firstName: "Daniel", lastName: "Shaw", email: "Daniel@ShawAnalytics.example", terms: true, privacy: true, username: "Daniel.Shaw" };
    for (const k of required) if (!(k in good)) {
      const f = REGISTRATION_FIELDS.find((x) => x.key === k)!;
      good[k] = f.type === "tel" ? "7700 900123" : f.type === "dial" ? "+44" : f.type === "country" ? "GB" : f.type === "select" ? f.options![0] : f.type === "language" ? "en" : "Shaw Analytics";
    }
    const ok = checkRegistration(good, rules);
    expect(ok.problems).toEqual([]);
    expect(ok.values.email).toBe("daniel@shawanalytics.example");
    expect(fullName(ok.values)).toBe("Daniel Shaw");
  });
  it("skips hidden fields entirely", () => {
    const rules = resolveFieldRules({ mobile: "hidden" });
    const r = checkRegistration({ mobile: "abc" }, rules);
    expect(r.problems.find((p) => p.path === "mobile")).toBeUndefined();
    expect(r.values.mobile).toBeUndefined();
  });
});
