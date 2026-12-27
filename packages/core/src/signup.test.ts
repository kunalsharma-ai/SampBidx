import { describe, expect, it } from "vitest";
import { TRIAL_DAYS_DEFAULT, freeSignupRules, isDisposableMail, slugFor, usernameFor } from "./signup";
import { checkRegistration, resolveFieldRules, sanitizeFieldRules, USERNAME_RE } from "./registration";

describe("free sign-up rules", () => {
  it("falls back to safe values when a stored setting is damaged", () => {
    for (const trialDays of [0, -1, 1.5, 9999, "30", null]) expect(freeSignupRules({ trialDays }).trialDays).toBe(TRIAL_DAYS_DEFAULT);
    expect(freeSignupRules({ trialDays: 45, trialEnabled: false })).toMatchObject({ trialDays: 45, trialEnabled: false, autoApprove: true });
    expect(freeSignupRules(null)).toMatchObject({ trialDays: 15, trialEnabled: true });
  });
  it("knows throw-away mailboxes, their subdomains and nothing else", () => {
    expect(isDisposableMail("a@mailinator.com")).toBe(true); expect(isDisposableMail("a@x.mailinator.com")).toBe(true);
    expect(isDisposableMail("a@gmail.com")).toBe(false); expect(isDisposableMail("a@notmailinator.com")).toBe(false);
  });
  it("makes valid addresses and usernames from any name", () => {
    expect(slugFor("Acme Research Pvt. Ltd.")).toBe("acme-research-pvt-ltd");
    for (const n of ["", "東京", "É", "a".repeat(200), "--"]) expect(slugFor(n)).toMatch(/^[a-z0-9-]{2,40}$/);
    expect(usernameFor("José Núñez")).toBe("jose.nunez"); expect(usernameFor("李", "li.wei@x.example")).toBe("li.wei"); expect(usernameFor("x".repeat(90))).toMatch(USERNAME_RE);
  });
});

describe("fields of a new organisation", () => {
  it("asks for the place and hides what is not needed, unless the Console decided otherwise", () => {
    expect(resolveFieldRules({}, true)).toMatchObject({ state: "required", city: "required", department: "hidden" });
    expect(resolveFieldRules({ city: "optional" }, true).city).toBe("optional"); expect(resolveFieldRules({}).city).toBe("optional");
  });
  it("saving the page does not change what invited people are asked", () => {
    expect(sanitizeFieldRules(resolveFieldRules({}, true), true)).toEqual({});
    expect(sanitizeFieldRules({ ...resolveFieldRules({}, true), website: "required" }, true)).toEqual({ website: "required" });
  });
  it("takes one full name apart", () => {
    const r = checkRegistration({ fullName: "Priya  Devi Nair", email: "p@x.example", terms: true, privacy: true }, { mobile: "hidden", dialCode: "hidden", country: "hidden", companyName: "hidden", industry: "hidden" });
    expect(r.problems).toEqual([]); expect(r.values).toMatchObject({ firstName: "Priya Devi", lastName: "Nair" });
  });
});
