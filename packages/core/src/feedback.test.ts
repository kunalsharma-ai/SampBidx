import { describe, expect, it } from "vitest";
import { DEFAULT_FEEDBACK, checkAnswer, feedbackConfig, feedbackFileKind, feedbackProblems, feedbackWords, fieldsOfCategory, fillFeedback, moduleOfRoute, similarity, statusOf, withoutSecrets } from "./feedback";

const copy = () => structuredClone(DEFAULT_FEEDBACK);

describe("feedback settings", () => {
  it("start valid, with the nine categories and ten statuses", () => {
    expect(feedbackProblems(DEFAULT_FEEDBACK)).toEqual([]); expect(DEFAULT_FEEDBACK.categories).toHaveLength(9);
    for (const s of ["Submitted", "Acknowledged", "Under Review", "Assigned", "In Progress", "Awaiting User Response", "Planned for Future Release", "Resolved", "Rejected", "Closed"]) expect(DEFAULT_FEEDBACK.statuses.map((x) => x.name)).toContain(s);
  });
  it("keep what the Console deleted deleted, and put back what the program needs", () => {
    const x = feedbackConfig({ categories: [DEFAULT_FEEDBACK.categories[0]], statuses: [{ key: "TESTING", name: "Testing", text: "", tone: "#000000", stage: "progress", active: true }], fields: [], events: { reply: { email: false } }, texts: { headline: "Hi" } });
    expect(x.categories).toHaveLength(1); expect(x.statuses.map((s) => s.key)).toEqual(["TESTING", ...DEFAULT_FEEDBACK.statuses.map((s) => s.key)]); expect(x.fields.map((f) => f.key)).toContain("description");
    expect(x.events.reply).toMatchObject({ email: false, inApp: true }); expect(x.texts).toMatchObject({ headline: "Hi", motto: DEFAULT_FEEDBACK.texts.motto }); expect(feedbackConfig(null)).toEqual(DEFAULT_FEEDBACK);
  });
  it("refuse what would break the workflow", () => {
    const bad = (f: (x: ReturnType<typeof copy>) => void) => { const x = copy(); f(x); return feedbackProblems(x).map((p) => p.path); };
    expect(bad((x) => x.categories.forEach((c) => { c.active = false; }))).toContain("categories"); expect(bad((x) => { x.statuses.find((s) => s.key === "RESOLVED")!.active = false; })).toContain("statuses"); expect(bad((x) => { x.statuses.find((s) => s.key === "RESOLVED")!.stage = "new"; })).toContain("statuses");
    expect(bad((x) => { x.fields.find((f) => f.key === "description")!.required = false; })).toContain("fields"); expect(bad((x) => { x.fields.push({ key: "team", label: "Team", help: "", type: "choice", options: ["A"], required: false, active: true, categories: [] }); })).toContain("fields"); expect(bad((x) => { x.events.reply.body = "Hi {password}"; })).toContain("events.reply"); expect(bad((x) => { x.quick[0].category = "gone"; })).toContain("quick");
  });
  it("ask for the steps of a bug only with a bug", () => {
    expect(fieldsOfCategory(DEFAULT_FEEDBACK, "bug").map((f) => f.key)).toEqual(expect.arrayContaining(["steps", "expected", "actual"])); expect(fieldsOfCategory(DEFAULT_FEEDBACK, "praise").map((f) => f.key)).not.toContain("steps"); expect(statusOf(DEFAULT_FEEDBACK, "old").name).toBe("old");
  });
});
describe("answers", () => {
  it("are checked by their kind", () => {
    const f = (type: string, o = {}) => ({ type, options: ["A", "B"], required: false, ...o }) as never;
    expect(checkAnswer(f("choice"), "A")).toEqual({ value: "A" }); expect(checkAnswer(f("choice"), "C")).toHaveProperty("problem"); expect(checkAnswer(f("number"), "4.5")).toEqual({ value: 4.5 }); expect(checkAnswer(f("number"), "x")).toHaveProperty("problem");
    expect(checkAnswer(f("date"), "2026-02-01")).toEqual({ value: "2026-02-01" }); expect(checkAnswer(f("date"), "soon")).toHaveProperty("problem"); expect(checkAnswer(f("yesno"), false)).toEqual({ value: false }); expect(checkAnswer(f("text", { required: true }), " ")).toHaveProperty("problem"); expect(checkAnswer(f("text"), "")).toEqual({ value: null });
  });
  it("fill only the words that exist", () => expect(fillFeedback("{reference} {title} {other}", { reference: "FB-1", title: "T" })).toBe("FB-1 T {other}"));
  it("never keep secrets, and leave ordinary sentences alone", () => {
    expect(withoutSecrets("my password: Hunter2!x stops")).toBe("my password: [removed] stops"); expect(withoutSecrets("Authorization: Bearer abcdefghijkl123456")).not.toContain("abcdefghijkl"); expect(withoutSecrets("eyJhbGciOiJIUzI1.eyJzdWIiOiIxMjM0.SflKxw")).toBe("[removed]"); expect(withoutSecrets("card 4111 1111 1111 1111 ok")).toBe("card [removed] ok");
    for (const s of ["I forgot my password and the reset is slow", "The token is missing on this page", "Bid BID-2026-0001 for 1,500 interviews, call +44 20 7946 0018", "Password: field is hidden"]) expect(withoutSecrets(s)).toBe(s);
  });
});
describe("similar submissions and pages", () => {
  it("find texts about the same thing", () => {
    const w = feedbackWords; expect(similarity(w("Export of the bid list is very slow"), w("Bid list export takes too long, slow"))).toBeGreaterThan(0.6); expect(similarity(w("Export of the bid list"), w("Dark theme for vendors"))).toBe(0); expect(similarity(w(""), w("a"))).toBe(0);
  });
  it("know the part of a page", () => {
    expect(moduleOfRoute("/app/bids/123")).toBe("Bids and requests"); expect(moduleOfRoute("/dashboards/clients?x=1")).toBe("Clients"); expect(moduleOfRoute("/app")).toBe("Home and Overview"); expect(moduleOfRoute("/app/nowhere")).toBeNull();
    expect(feedbackFileKind("a.PNG")).toBe("images"); expect(feedbackFileKind("a.svg")).toBeNull(); expect(feedbackFileKind("a.exe")).toBeNull();
  });
});
