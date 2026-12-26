import { describe, expect, it } from "vitest";
import { bidJourney, journeyPercent, mailState, wentOut, type JourneyFacts } from "./bid360";

const at = (h: number) => new Date(Date.UTC(2027, 0, 4, h));
const state = (f: JourneyFacts, now = at(12)) => Object.fromEntries(bidJourney(f, now).map((s) => [s.key, s.state]));
const start = { received: { at: at(1) }, created: { at: at(2), by: "a" }, assigned: { at: at(3), by: "b" } };

describe("the journey of a bid", () => {
  it("marks one step active and nothing after it as done", () => {
    expect(state({ status: "under_analysis", done: start })).toMatchObject({ assigned: "done", specs: "active", feasibility: "pending", sent: "pending", outcome: "pending" });
  });
  it("calls a step without a record skipped once a later one is finished", () => {
    const s = state({ status: "quotation_sent", done: { ...start, prepared: { at: at(4) }, approved: { at: at(5) }, sent: { at: at(6) } } });
    expect(s).toMatchObject({ specs: "skipped", feasibility: "skipped", review: "skipped", sent: "done", followup: "active", response: "pending" });
  });
  it("shows a delay only after the deadline of the open step", () => {
    const f: JourneyFacts = { status: "under_analysis", done: start, due: { specs: at(10) } };
    expect(state(f, at(9)).specs).toBe("active"); expect(state(f, at(11)).specs).toBe("delayed");
  });
  it("knows that a step was finished late", () => {
    const f: JourneyFacts = { status: "quotation_sent", done: { ...start, sent: { at: at(8) } }, due: { sent: at(7) } };
    expect(bidJourney(f, at(9)).find((s) => s.key === "sent")).toMatchObject({ state: "done", late: true, minutes: 300 });
  });
  it("keeps a started step open and leaves nothing open when the bid is decided", () => {
    expect(state({ status: "approval_pending", done: { ...start, prepared: { at: at(4) } }, started: { review: { at: at(5) } } }).review).toBe("active");
    const s = bidJourney({ status: "lost", done: { ...start, outcome: { at: at(9) } }, started: { review: { at: at(5) } } }, at(10));
    expect(s.some((x) => ["active", "delayed", "pending"].includes(x.state))).toBe(false); expect(s.at(-1)).toMatchObject({ label: "Lost", state: "done" }); expect(journeyPercent(s)).toBe(100);
  });
  it("pauses on hold", () => { const s = state({ status: "on_hold", done: start }); expect(s.outcome).toBe("active"); expect(s.specs).toBe("pending"); });
  it("does not invent a duration when steps were recorded out of order", () => {
    expect(bidJourney({ status: "draft", done: { received: { at: at(5) }, created: { at: at(2) } } }, at(6))[1].minutes).toBeNull();
  });
});

describe("e-mail status", () => {
  it("follows the answer of the mail server, not the button", () => {
    expect(["QUEUED", "SENDING", "RETRYING", "SCHEDULED", "DRAFT"].map((status) => mailState({ status }))).toEqual(Array(5).fill("waiting"));
    expect(mailState({ status: "SENT", sentAt: at(1) })).toBe("accepted"); expect(mailState({ status: "SENT" })).toBe("waiting"); expect(mailState({ status: "FAILED" })).toBe("failed"); expect(mailState(null)).toBe("none");
    expect(wentOut({ status: "BOUNCED" })).toBe(true); expect(wentOut({ status: "FAILED" })).toBe(false);
  });
});
