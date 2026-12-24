import { describe, expect, it } from "vitest";
import { addMonthsUtc, DEFAULT_SUBSCRIPTION_RULES as D, renewedEnd, sanitizeSubscriptionOverrides, subscriptionEnd, subscriptionMail, subscriptionRules, subscriptionText, subscriptionView } from "./subscription";

const end = new Date("2027-01-31T00:00:00Z");
const at = (s: string) => new Date(s);
const view = (now: string, lockAt?: Date) => subscriptionView({ endsAt: end, now: at(now), rules: D, lockAt });

describe("subscription stages", () => {
  it("moves through every stage at the exact second", () => {
    expect(view("2026-12-31T23:59:59Z")).toMatchObject({ phase: "ACTIVE", daysLeft: 31 });
    expect(view("2027-01-01T00:00:00Z")).toMatchObject({ phase: "EXPIRING", daysLeft: 30, reminderDay: 30 });
    expect(view("2027-01-16T00:00:00Z")).toMatchObject({ reminderDay: 15 });
    expect(view("2027-01-24T00:00:00Z")).toMatchObject({ reminderDay: 7 });
    expect(view("2027-01-28T00:00:00Z")).toMatchObject({ reminderDay: 3 });
    expect(view("2027-01-30T23:59:59Z")).toMatchObject({ phase: "EXPIRING", daysLeft: 1, reminderDay: 1 });
    expect(view("2027-01-31T00:00:00Z")).toMatchObject({ phase: "GRACE", graceDaysLeft: 7 });
    expect(view("2027-02-06T23:59:59Z")).toMatchObject({ phase: "GRACE", graceDaysLeft: 1 });
    expect(view("2027-02-07T00:00:00Z")).toMatchObject({ phase: "LOCKED", graceDaysLeft: 0 });
  });
  it("uses a lock date set by hand, never before the end date, and no grace when it is 0", () => {
    expect(view("2027-02-09T00:00:00Z", at("2027-02-10T00:00:00Z")).phase).toBe("GRACE");
    expect(view("2027-01-30T00:00:00Z", at("2027-01-01T00:00:00Z")).phase).toBe("EXPIRING");
    expect(subscriptionView({ endsAt: end, now: end, rules: { ...D, graceDays: 0 } }).phase).toBe("LOCKED");
    expect(subscriptionView({ endsAt: null, now: end, rules: D }).phase).toBe("NONE");
  });
  it("takes the earlier of trial and subscription end, as before", () => {
    const a = at("2027-01-01T00:00:00Z");
    expect(subscriptionEnd({ status: "TRIAL", trialEndsAt: a, validUntil: end })).toEqual(a);
    expect(subscriptionEnd({ status: "ACTIVE", trialEndsAt: a, validUntil: end })).toEqual(end);
    expect(subscriptionEnd({ status: "ACTIVE", trialEndsAt: a, validUntil: null })).toBeNull();
  });
  it("renews from the end date, or from today when it has passed", () => {
    expect(addMonthsUtc(end, 1).toISOString()).toBe("2027-02-28T00:00:00.000Z");
    expect(renewedEnd({ endsAt: end, now: at("2027-01-10T00:00:00Z"), billingCycle: "ANNUAL" }).toISOString()).toBe("2028-01-31T00:00:00.000Z");
    expect(renewedEnd({ endsAt: end, now: at("2027-03-01T10:00:00Z"), billingCycle: "CUSTOM", customCycleDays: 10 }).toISOString()).toBe("2027-03-11T10:00:00.000Z");
  });
});

describe("subscription rules and wording", () => {
  it("layers client overrides on the Console defaults and drops bad values", () => {
    const r = subscriptionRules({ graceDays: 5, reminderDays: [3, 10, 3], wording: { locked: { title: "Paused" } } }, { graceDays: -1, lockMode: "READ_ONLY", supportChatUrl: "javascript:alert(1)" });
    expect(r).toMatchObject({ graceDays: 5, reminderDays: [10, 3], lockMode: "READ_ONLY", supportChatUrl: "" });
    expect(r.wording.locked).toEqual({ ...D.wording.locked, title: "Paused" });
    expect(sanitizeSubscriptionOverrides("x")).toEqual({});
  });
  it("writes for each audience and escapes names in the e-mail", () => {
    const v = view("2027-02-01T00:00:00Z");
    const text = subscriptionText(D.wording.expired, "member", { company: "A<b>", plan: "Pro", view: v });
    expect(text.body).toContain("Ask your Super Admin");
    const m = subscriptionMail({ moment: "expired", audience: "member", text, userName: "Ann", company: "A<b>", plan: "Pro", view: v, lockMode: "FULL", url: "https://x.io" });
    expect(m.html).toContain("A&lt;b&gt;");
    expect(m.html).not.toContain("Renew now");
    expect(m.html).toContain("7 Feb 2027");
    expect(m.html).toContain("viewport");
  });
});
