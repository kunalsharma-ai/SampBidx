import { describe, expect, it } from "vitest";
import { cleanModules, cleanPermissions, clientState, EXT_MODULES, EXT_PERMISSIONS, EXT_PRESETS, EXT_SIDES, EXT_USERNAME, extClosedText, extEffective, extState, mayReleaseNow, requestText, slugPart, suggestUsername, vendorState } from "./external";

const day = 86_400_000, now = new Date("2027-03-10T12:00:00Z"), at = (n: number) => new Date(+now + n * day);
describe("workspaces", () => {
  it("knows if a workspace is open", () => {
    const w = { status: "ACTIVE", startsAt: null, expiresAt: null, activatedAt: at(-5) };
    expect(extState(w, now)).toBe("ACTIVE"); expect(extState({ ...w, activatedAt: null }, now)).toBe("PENDING"); expect(extState({ ...w, startsAt: at(2) }, now)).toBe("SCHEDULED"); expect(extState({ ...w, expiresAt: at(-1) }, now)).toBe("EXPIRED");
    expect(extState({ ...w, status: "SUSPENDED", expiresAt: at(-1) }, now)).toBe("SUSPENDED"); expect(extState({ ...w, status: "REVOKED" }, now)).toBe("REVOKED");
    for (const s of ["SUSPENDED", "EXPIRED", "REVOKED", "SCHEDULED"] as const) expect(extClosedText(s)).toBeTruthy(); expect(extClosedText("ACTIVE")).toBeNull();
  });
  it("gives no permission without its module, and none of the other side", () => {
    for (const side of EXT_SIDES) { const all = EXT_PERMISSIONS[side].map((p) => p.key); expect(extEffective(side, [], all)).toEqual([]); for (const p of EXT_PERMISSIONS[side]) expect(EXT_MODULES[side].some((m) => m.key === p.module)).toBe(true); for (const p of EXT_PRESETS) expect(cleanPermissions(side, p.permissions[side]).sort()).toEqual([...p.permissions[side]].sort()); }
    expect(cleanPermissions("VENDOR", ["quote.decide", "rfq.submit"])).toEqual([]); expect(cleanModules("CLIENT", ["awards", "rfqs", "nothing"])).toEqual(["rfqs"]);
  });
  it("makes usernames and addresses", () => { expect(suggestUsername("Zoë van der Berg")).toMatch(EXT_USERNAME); expect(slugPart("Müller & Söhne GmbH")).toBe("muller-sohne-gmbh"); expect(EXT_USERNAME.test("a b")).toBe(false); });
  it("writes a request in plain words", () => { const t = requestText({ title: "T", objective: "Why", countries: ["GB"], documents: [], quoteBy: "2027-05-02", budget: "900", currency: "USD" }, () => "United Kingdom"); expect(t.flatMap((s) => s.rows)).toEqual(expect.arrayContaining([["Country", "United Kingdom"], ["Budget", "USD 900"], ["Quotation needed by", "2 May 2027"]])); });
  it("releases at once only when a person approved or may approve", () => { expect(mayReleaseNow({ canApprove: false, needsApproval: true, approvedByPerson: false })).toBe(false); for (const o of [{ canApprove: true, needsApproval: true, approvedByPerson: false }, { canApprove: false, needsApproval: false, approvedByPerson: false }, { canApprove: false, needsApproval: true, approvedByPerson: true }]) expect(mayReleaseNow(o)).toBe(true); });
});
describe("states in the words of the outside", () => {
  it("client", () => { const r = (response: string | null, expired = false) => ({ status: "RELEASED", response, expired }); expect(clientState({ stage: "RECEIVED" })).toBe("SUBMITTED"); expect(clientState({ stage: "RECEIVED", question: true })).toBe("CLARIFY"); expect(clientState({ stage: "x", bidStatus: "quotation_sent", release: r(null) })).toBe("QUOTED"); expect(clientState({ stage: "x", bidStatus: "quotation_sent", release: r(null, true) })).toBe("EXPIRED"); expect(clientState({ stage: "x", bidStatus: "won", release: r("ACCEPTED"), project: { completed: true, running: false } })).toBe("COMPLETED"); });
  it("vendor", () => { const f = { status: "SENT", viewed: false, draft: false, quotes: 0, revisionAsked: false, question: false, requestStatus: "SENT", overdue: false, awarded: false }; expect(vendorState(f)).toBe("NEW"); expect(vendorState({ ...f, viewed: true })).toBe("VIEWED"); expect(vendorState({ ...f, viewed: true, draft: true })).toBe("DRAFTING"); expect(vendorState({ ...f, status: "RESPONDED", quotes: 1 })).toBe("SUBMITTED"); expect(vendorState({ ...f, status: "RESPONDED", quotes: 1, revisionAsked: true })).toBe("REVISION"); expect(vendorState({ ...f, status: "RESPONDED", quotes: 2 })).toBe("REVISED"); expect(vendorState({ ...f, status: "SELECTED", quotes: 1, awarded: true })).toBe("AWARDED"); });
});
