import { describe, expect, it } from "vitest";
import { completePolicy, DEFAULT_POLICY, followUpDue, followUpStatus, parseChainHeaders, planFor, policyChange, policyProblems, replySubject, sameSubject, shadowedRules, stageAt, type PolicyRule } from "./followUpPolicy";
import { FOLLOW_UP_STAGES, FOLLOW_UP_TEMPLATES } from "./followUpTemplates";
import { extractPlaceholders, MAIL_PLACEHOLDERS, renderMailTemplate, templateProblems } from "./mail";

const IST = { timezone: "Asia/Kolkata", workingDays: [1, 2, 3, 4, 5], startHour: 9, endHour: 18, holidays: ["2026-12-25"] };
const at = (from: string, after: number, unit: "days" | "business_days" | "weeks", o = {}) => followUpDue(new Date(from), { after, unit }, { ...DEFAULT_POLICY, ...o }, IST).toISOString();
const rule = (o: Partial<PolicyRule["when"]>, then: Partial<PolicyRule["then"]> = {}, name = "Rule"): PolicyRule => ({ id: name, name, active: true, when: { purposes: [], bidCategories: [], priorities: [], clientIds: [], clientGroups: [], minAmount: null, maxAmount: null, currency: null, ...o }, then: { off: false, stages: null, repeat: null, max: null, mode: null, priority: null, category: null, ...then } });

describe("when a follow-up is due", () => {
  it("counts business days in the company's time zone and skips weekends and holidays", () => {
    // Wednesday 23 Dec, 15:00 in India; the 24th is one business day later, the 25th a holiday, then a weekend.
    expect(at("2026-12-23T09:30:00Z", 1, "business_days")).toBe("2026-12-25T04:30:00.000Z".replace("25", "24"));
    expect(at("2026-12-23T09:30:00Z", 2, "business_days")).toBe("2026-12-28T04:30:00.000Z");
    // Late evening in UTC is already the next day in India.
    expect(at("2026-12-20T20:00:00Z", 1, "business_days")).toBe("2026-12-22T04:30:00.000Z");
  });
  it("moves a calendar day off the weekend, unless weekends are allowed", () => {
    expect(at("2026-12-17T09:30:00Z", 2, "days")).toBe("2026-12-21T04:30:00.000Z");
    expect(at("2026-12-17T09:30:00Z", 2, "days", { skipWeekends: false })).toBe("2026-12-19T04:30:00.000Z");
    expect(at("2026-12-17T09:30:00Z", 1, "days", { days: [3] })).toBe("2026-12-23T04:30:00.000Z");
  });
  it("keeps the same day when the preferred time is still ahead, and goes to the next day otherwise", () => {
    expect(at("2026-12-17T03:00:00Z", 0, "days")).toBe("2026-12-17T04:30:00.000Z");
    expect(at("2026-12-17T09:00:00Z", 0, "days")).toBe("2026-12-18T04:30:00.000Z");
  });
});

describe("rules", () => {
  it("uses the first rule that matches, so two rules never both apply", () => {
    const p = completePolicy({ rules: [rule({ priorities: ["URGENT"] }, { stages: [{ after: 1, unit: "days", template: null }], max: 6 }, "Urgent"), rule({ minAmount: 10000, currency: "USD" }, { mode: "APPROVE" }, "Large")] });
    expect(planFor(p, { purpose: "QUOTATION", priority: "URGENT", amount: 50000, currency: "USD" })).toMatchObject({ ruleName: "Urgent", max: 6, mode: "REMIND" });
    expect(planFor(p, { purpose: "QUOTATION", amount: 50000, currency: "USD" })).toMatchObject({ ruleName: "Large", mode: "APPROVE", category: "QUOTATION" });
    expect(planFor(p, { purpose: "QUOTATION", amount: 50000, currency: "EUR" }).ruleName).toBeNull();
    expect(planFor(p, { purpose: "GENERAL" }).on).toBe(false);
  });
  it("warns about a rule that can never be used", () => {
    expect(shadowedRules([rule({ purposes: ["QUOTATION"] }, {}, "A"), rule({ purposes: ["QUOTATION"], priorities: ["HIGH"] }, {}, "B")])).toEqual([{ rule: "B", by: "A" }]);
    expect(shadowedRules([rule({ priorities: ["HIGH"] }, {}, "A"), rule({ purposes: ["QUOTATION"] }, {}, "B")])).toEqual([]);
  });
  it("goes on with the later interval until the highest number is reached", () => {
    const plan = planFor(DEFAULT_POLICY, { purpose: "QUOTATION" });
    expect([0, 1, 2, 3, 4].map((n) => stageAt(plan, n)?.after ?? null)).toEqual([1, 2, 2, 5, null]);
  });
  it("names the right a change needs, and finds mistakes", () => {
    expect(policyChange(DEFAULT_POLICY, { ...DEFAULT_POLICY, max: 6 })).toEqual(["intervals"]);
    expect(policyChange(DEFAULT_POLICY, { ...DEFAULT_POLICY, time: "09:00", escalation: { on: false, afterDays: 2, to: "ADMINS" } })).toEqual(["escalation", "settings"]);
    expect(policyProblems(DEFAULT_POLICY)).toEqual([]);
    expect(policyProblems({ ...DEFAULT_POLICY, time: "25:00", max: 0 })).toHaveLength(2);
  });
});

describe("status of a follow-up", () => {
  const now = new Date("2026-12-17T20:00:00Z"); // already the 18th in India
  it("follows the company's day", () => {
    expect(followUpStatus({ status: "PENDING", dueAt: "2026-12-18T04:30:00Z" }, { now, timezone: "Asia/Kolkata" })).toBe("DUE_TODAY");
    expect(followUpStatus({ status: "PENDING", dueAt: "2026-12-17T04:30:00Z" }, { now, timezone: "Asia/Kolkata" })).toBe("OVERDUE");
    expect(followUpStatus({ status: "COMPLETED", dueAt: now, sentAt: now }, { latest: true })).toBe("AWAITING");
    expect(followUpStatus({ status: "COMPLETED", dueAt: now, sentAt: now })).toBe("SENT");
    expect(followUpStatus({ status: "COMPLETED", dueAt: now })).toBe("COMPLETED");
  });
});

describe("e-mail chains", () => {
  it("answers with one Re:", () => {
    expect(replySubject("RE: Re: AW: RFQ brand study")).toBe("Re: RFQ brand study");
    expect(sameSubject("Fwd: RFQ brand study", "rfq brand study")).toBe(true);
  });
  it("reads pasted headers, also folded ones, and a bare Message-ID", () => {
    const h = parseChainHeaders("Message-ID: <a1@mail.orbit.example>\nReferences: <r1@x.example>\n <r2@x.example>\nSubject: RFQ: brand study\nFrom: Asha <Asha@Orbit.example>\n");
    expect(h).toMatchObject({ messageId: "<a1@mail.orbit.example>", references: ["<r1@x.example>", "<r2@x.example>"], subject: "RFQ: brand study", from: "asha@orbit.example" });
    expect(parseChainHeaders("a1@mail.orbit.example")?.messageId).toBe("<a1@mail.orbit.example>");
    expect(parseChainHeaders("hello there")).toBeNull();
  });
});

describe("the ready-made follow-up e-mails", () => {
  it("are 30, in every stage, with known placeholders only", () => {
    expect(FOLLOW_UP_TEMPLATES).toHaveLength(30);
    expect(new Set(FOLLOW_UP_TEMPLATES.map((t) => t.key)).size).toBe(30);
    expect(new Set(FOLLOW_UP_TEMPLATES.map((t) => t.stage)).size).toBe(Object.keys(FOLLOW_UP_STAGES).length);
    for (const t of FOLLOW_UP_TEMPLATES) expect(templateProblems(t.subject, t.html), t.key).toEqual([]);
  });
  it("are filled whichever way a variable is written, and say what is missing", () => {
    const samples = Object.fromEntries(MAIL_PLACEHOLDERS.map((p) => [p.key, p.sample]));
    for (const t of FOLLOW_UP_TEMPLATES) { const r = renderMailTemplate(t.subject, t.html, samples); expect([r.unknown, r.missing], t.key).toEqual([[], []]); expect(r.html).not.toContain("{{"); }
    expect(extractPlaceholders("{{Bid_ID}} {{bid_id}} {{Employee_Name}}")).toEqual(["bid_id", "employee_name"]);
    expect(renderMailTemplate("{{Bid_ID}}", "{{Employee_Name}}", { bid_id: "B1", sender_name: "Rita" })).toMatchObject({ subject: "B1", html: "Rita", missing: [] });
    expect(renderMailTemplate("x", "{{Quotation_Amount}}", {}).missing).toEqual(["quotation_amount"]);
  });
});
