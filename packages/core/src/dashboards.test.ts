import { describe, expect, it } from "vitest";
import { addTat, DEFAULT_TAT, dueReminder, formatMinutes, milestoneTimes, tatClock, tatMinutes, tatMoment, tatRuleFor, tatSettings } from "./tat";
import { DEFAULT_RANKING, EMPTY_STATS, guessVendorColumns, priceSpread, quoteTotal, rankedPriority, reliability, vendorResponse } from "./vendorDesk";
import { projectDeadline, projectState } from "./projectDesk";

const S = DEFAULT_TAT; const d = (s: string) => new Date(s);
const cal = { ...S, timezone: "Asia/Kolkata", holidays: ["2027-01-26"] };

describe("TAT rules", () => {
  it("uses the default times by study type", () => {
    expect(tatRuleFor(S, { category: "quantitative" }).minutes).toBe(30);
    expect(tatRuleFor(S, { category: "qualitative", countries: 1 }).minutes).toBe(60);
    expect(tatRuleFor(S, { category: "qualitative", methodologies: ["Ethnography"] }).minutes).toBe(120);
    expect(tatRuleFor(S, { category: "qualitative", countries: 3 }).minutes).toBe(120);
    expect(tatRuleFor(S, {})).toMatchObject({ id: "other", minutes: 60 });
  });
  it("reads the study type from the methodology before a bid form exists", () => {
    expect(tatRuleFor(S, { methodologies: ["Telephone survey (CATI)"] }).name).toBe("Quantitative");
    expect(tatRuleFor(S, { methodologies: ["Qualitative Research"] }).name).toBe("Qualitative");
  });
  it("puts a client's own rule first, wherever it stands", () => {
    const s = tatSettings({ rules: [...S.rules, { id: "c", name: "Orbit", minutes: 15, enabled: true, match: { clientId: "x" } }] });
    expect(tatRuleFor(s, { category: "quantitative", clientId: "x" }).minutes).toBe(15);
    expect(tatRuleFor(s, { category: "quantitative", clientId: "y" }).minutes).toBe(30);
  });
  it("uses rules that are switched on only", () => {
    const f = { category: "quantitative", industry: "FMCG, Healthcare" };
    expect(tatRuleFor(S, f).id).toBe("quantitative");
    expect(tatRuleFor(tatSettings({ rules: S.rules.map((r) => ({ ...r, enabled: true })) }), f).id).toBe("healthcare");
  });
});

describe("TAT time", () => {
  it("counts working time across nights, weekends and holidays in the chosen zone", () => {
    // Friday 17:30 in India: 30 minutes on Friday, then Monday from 09:00
    expect(addTat(d("2027-01-22T12:00:00Z"), 60, "working", cal).toISOString()).toBe("2027-01-25T04:00:00.000Z");
    // Monday 17:30 with Tuesday a holiday: Wednesday 09:30
    expect(addTat(d("2027-01-25T12:00:00Z"), 60, "working", cal).toISOString()).toBe("2027-01-27T04:00:00.000Z");
    expect(tatMinutes(d("2027-01-22T12:00:00Z"), d("2027-01-25T04:00:00Z"), "working", cal)).toBe(60);
    expect(tatMinutes(d("2027-01-23T06:00:00Z"), d("2027-01-24T06:00:00Z"), "working", cal)).toBe(0);
    expect(addTat(d("2027-01-22T12:00:00Z"), 60, "elapsed", cal).toISOString()).toBe("2027-01-22T13:00:00.000Z");
  });
  it("keeps working hours right when the clocks change", () => {
    const berlin = { ...cal, timezone: "Europe/Berlin", workingDays: [0, 1, 2, 3, 4, 5, 6], holidays: [] };
    expect(addTat(d("2027-03-27T16:30:00Z"), 60, "working", berlin).toISOString()).toBe("2027-03-28T07:30:00.000Z");
  });
  it("never hangs on a calendar without working hours", () => {
    expect(addTat(d("2027-01-22T12:00:00Z"), 60, "working", { ...cal, workingDays: [] }).toISOString()).toBe("2027-01-22T13:00:00.000Z");
  });
  it("goes through the colours", () => {
    const at = (m: number, x = {}) => tatClock({ startedAt: "2027-01-22T12:00:00Z", deadline: "2027-01-22T13:00:00Z", ...x }, cal, new Date(+d("2027-01-22T12:00:00Z") + m * 60_000));
    expect([0, 29, 30, 44, 45, 53, 54, 60, 61].map((m) => at(m).state)).toEqual(["sufficient", "sufficient", "progressing", "progressing", "approaching", "approaching", "critical", "critical", "breached"]);
    expect(at(90).remainingMinutes).toBe(-30);
    expect(at(500, { endedAt: "2027-01-22T12:40:00Z" })).toMatchObject({ state: "met", running: false, elapsedMinutes: 40 });
    expect(at(0, { endedAt: "2027-01-22T14:00:00Z" }).state).toBe("missed");
    expect(at(0, { endedAt: "2027-01-22T14:00:00Z", cancelled: true }).state).toBe("stopped");
  });
  it("shows overdue by the clock although the office is closed", () => {
    const c = tatClock({ startedAt: "2027-01-22T11:30:00Z", deadline: "2027-01-22T12:30:00Z", basis: "working" }, cal, d("2027-01-23T00:30:00Z"));
    expect(c).toMatchObject({ state: "breached", remainingMinutes: -720 }); expect(c.percent).toBeGreaterThanOrEqual(100);
  });
  it("sends one reminder per step, and one for several missed steps", () => {
    const t = { startedAt: "2027-01-22T12:00:00Z", deadline: "2027-01-22T13:00:00Z" };
    expect(dueReminder(t, S, [], d("2027-01-22T12:29:00Z"))).toBeNull();
    expect(dueReminder(t, S, [], d("2027-01-22T12:30:00Z"))?.send.key).toBe("50");
    expect(dueReminder(t, S, ["50"], d("2027-01-22T12:31:00Z"))).toBeNull();
    expect(dueReminder(t, S, [], d("2027-01-22T13:31:00Z"))).toMatchObject({ send: { key: "+1" }, covered: ["50", "75", "90", "100", "+1"] });
    expect(dueReminder(t, S, ["100", "+1", "+2", "+3", "+4"], d("2027-01-25T13:31:00Z"))).toBeNull();
    expect(tatMoment(d(t.startedAt), d(t.deadline), 75, "elapsed", cal).toISOString()).toBe("2027-01-22T12:45:00.000Z");
  });
  it("measures each milestone from the one before", () => {
    const m = milestoneTimes({ received: "2027-01-22T12:00:00Z", reviewed: "2027-01-22T12:10:00Z", submitted: "2027-01-22T12:50:00Z" });
    expect(m.map((x) => x.minutes)).toEqual([0, 10, null, null, null, null, null, 40]);
    expect(formatMinutes(125)).toBe("2h 05m"); expect(formatMinutes(-0.5, true)).toBe("0m 30s"); expect(formatMinutes(1500)).toBe("1d 1h");
  });
});

describe("vendors", () => {
  const st = { ...EMPTY_STATS, sent: 10, answered: 9, quoted: 8, onTime: 9, selected: 4, completed: 3 };
  it("scores only what is known and ranks by it", () => {
    expect(reliability(EMPTY_STATS, 90).score).toBeNull();
    expect(reliability(st, null).score).toBe(85);
    expect(rankedPriority(st, null, DEFAULT_RANKING)).toBe(1);
    expect(rankedPriority({ ...st, issues: 3 }, null, DEFAULT_RANKING)).toBe(2);
    expect(rankedPriority({ ...st, sent: 2 }, null, DEFAULT_RANKING)).toBeNull();
  });
  it("tells where a request stands", () => {
    const now = d("2027-01-22T12:00:00Z"); const i = (x: object) => ({ status: "INVITED", quoted: false, dueAt: "2027-01-23T12:00:00Z", ...x });
    expect(vendorResponse(i({}), "DRAFT", now)).toBe("PREPARED"); expect(vendorResponse(i({}), "SENT", now)).toBe("SENT");
    expect(vendorResponse(i({ viewedAt: now }), "SENT", now)).toBe("DELIVERED"); expect(vendorResponse(i({ phase: "ACKNOWLEDGED" }), "SENT", now)).toBe("ACKNOWLEDGED");
    expect(vendorResponse(i({ dueAt: "2027-01-21T12:00:00Z", phase: "ACKNOWLEDGED" }), "SENT", now)).toBe("NO_RESPONSE"); expect(vendorResponse(i({}), "CLOSED", now)).toBe("EXPIRED");
    expect(vendorResponse(i({ status: "QUOTED", quoted: true, phase: "ACKNOWLEDGED" }), "SENT", now)).toBe("COSTING_RECEIVED"); expect(vendorResponse(i({ status: "QUOTED", quoted: true, phase: "NEGOTIATION" }), "SENT", now)).toBe("NEGOTIATION");
    expect(vendorResponse(i({ status: "SELECTED", quoted: true }), "AWARDED", now)).toBe("APPROVED"); expect(vendorResponse(i({ status: "NOT_SELECTED", quoted: true }), "AWARDED", now)).toBe("REJECTED");
  });
  it("adds up a quotation and never mixes currencies", () => {
    const needs = [{ country: "US", sampleSize: 100 }, { country: "DE", sampleSize: 50 }];
    expect(quoteTotal([{ country: "US", cpi: "4.10", setupFee: 100 }, { country: "DE", cpi: 6 }], needs, { additionalCharges: 50, taxes: "10.5" })).toBe("870.50");
    expect(quoteTotal([{ country: "US" }], needs)).toBeNull(); expect(quoteTotal([], needs, { totalCost: 900, taxes: 90 })).toBe("990.00");
    expect(priceSpread([{ currency: "USD", total: "10" }, { currency: "USD", total: "20" }, { currency: "EUR", total: "5" }])).toEqual([{ currency: "USD", count: 2, lowest: "10.00", highest: "20.00", average: "15.00" }, { currency: "EUR", count: 1, lowest: "5.00", highest: "5.00", average: "5.00" }]);
  });
  it("recognises the columns of a list", () => {
    expect(guessVendorColumns(["Supplier Name", "E-mail", "Mobile", "Countries covered", "Country", "Methods", "Something"])).toEqual({ name: 0, email: 1, phone: 2, countriesCovered: 3, country: 4, methodologies: 5 });
  });
});

describe("projects", () => {
  it("reads SAMPTREK's words", () => {
    expect(["in_progress", "On Hold", "completed", "Closed", "awaiting client input", "", "Fieldwork", "cancelled"].map((s) => projectState(s))).toEqual(["IN_PROGRESS", "ON_HOLD", "COMPLETED", "CLOSED", "AWAITING_ACTION", "NEW", "IN_PROGRESS", "CANCELLED"]);
  });
  it("counts the expected day as a whole day", () => {
    const p = { state: "IN_PROGRESS", expectedCompletion: "2027-01-22T00:00:00Z" };
    expect(projectDeadline(p, d("2027-01-22T20:00:00Z"))).toBe("soon"); expect(projectDeadline(p, d("2027-01-23T01:00:00Z"))).toBe("overdue"); expect(projectDeadline({ ...p, state: "COMPLETED" }, d("2028-01-01T00:00:00Z"))).toBe("none");
  });
});
