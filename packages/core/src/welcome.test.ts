import { describe, expect, it } from "vitest";
import { DEFAULT_WELCOME, cleanWelcome, dayPart, nameParts, pickWelcome, welcomeFor, welcomeFromGreeting, welcomeTiming } from "./index";

const everything = () => true, only = (...k: string[]) => (f: string) => k.includes(f);

describe("welcome settings", () => {
  it("complete whatever was stored and keep what the Console wrote", () => {
    expect(cleanWelcome(null)).toEqual(DEFAULT_WELCOME); expect(cleanWelcome(DEFAULT_WELCOME)).toEqual(DEFAULT_WELCOME);
    const s = cleanWelcome({ seconds: 99, transition: "spin", start: "short", pauseHours: 5, tagline: "", messages: [{ id: "a", text: "  Hi   there " }, { id: "a", text: "Two", level: "king", about: "nothing" }, { text: "" }], media: { logoLight: "../etc" }, headlines: { morning: ["", " Up, {name}! "] }, workspaces: { member: { without: ["rfq", "c_plans", "x"] } } });
    expect(s).toMatchObject({ seconds: 10, transition: "cinematic", start: "short", pauseHours: 8, tagline: "", media: { logoLight: null } });
    expect(s.messages.map((m) => [m.text, m.level, m.about])).toEqual([["Hi there", "any", null], ["Two", "any", null]]); expect(new Set(s.messages.map((m) => m.id)).size).toBe(2);
    expect(s.headlines.morning).toEqual(["Up, {name}!"]); expect(s.headlines.night).toEqual(DEFAULT_WELCOME.headlines.night); expect(s.workspaces.member.without).toEqual(["rfq"]);
    expect(cleanWelcome({ messages: [] }).messages).toEqual([]);
  });
  it("bring settings of the first design to the new one and leave own words alone", () => {
    const old = cleanWelcome({ seconds: 8, tagline: "Every industry. Every bid. One intelligent platform.", elements: { story: true, photo: false }, headlines: { morning: ["Good morning, {name}!", "Welcome back, {name}!"], evening: ["Namaste, {name}!"] }, messages: [{ id: "opportunities", text: "Ready?" }] });
    expect(old).toMatchObject({ seconds: 5, tagline: DEFAULT_WELCOME.tagline, elements: { story: false, photo: false, film: true }, headlines: { morning: DEFAULT_WELCOME.headlines.morning, evening: ["Namaste, {name}!"] } }); expect(old.messages.map((m) => m.id)).toEqual(["big_win", "opportunities"]);
    expect(cleanWelcome({ seconds: 6.5, tagline: "Ours" })).toMatchObject({ seconds: 6.5, tagline: "Ours" }); expect(cleanWelcome({ ...old, seconds: 8, elements: { story: true } })).toMatchObject({ seconds: 8, elements: { story: true } });
  });
  it("take over the switch and the own texts of the earlier greeting", () => {
    const s = welcomeFromGreeting({ enabled: false, messages: { admin: "Welcome back. Your teams and bidding operations are ready.", member: "Have a great day at Acme" } });
    expect(s.enabled).toBe(false); expect(s.messages[0]).toMatchObject({ text: "Have a great day at Acme", level: "member" }); expect(s.messages).toHaveLength(DEFAULT_WELCOME.messages.length + 1);
  });
});

describe("the welcome of one person", () => {
  it("tells only steps of features the person has", () => {
    const told = { ...DEFAULT_WELCOME, elements: { ...DEFAULT_WELCOME.elements, story: true } }; expect(welcomeFor(DEFAULT_WELCOME, { level: "super", can: everything }).stages).toEqual([]);
    const all = welcomeFor(told, { level: "super", can: everything }); expect(all.stages.map((s) => s.key)).toEqual(["rfq", "bids", "partners", "quotation", "approval", "followup", "analytics"]);
    const some = welcomeFor(told, { level: "member", can: only("rfqs", "clients") }); expect(some.stages.map((s) => [s.key, s.title])).toEqual([["rfq", "A request arrives"], ["partners", "The client joins"]]);
    expect(some.messages.map((m) => m.id)).toContain("m_request"); for (const id of ["m_steps", "m_follow", "count", "s_control", "c_ready"]) expect(some.messages.map((m) => m.id)).not.toContain(id);
  });
  it("keeps the Console and the organisations apart", () => {
    const c = welcomeFor({ ...DEFAULT_WELCOME, elements: { ...DEFAULT_WELCOME.elements, story: true } }, { level: "console", can: () => false }); expect(c.stages.map((s) => s.key)).toEqual(["c_clients", "c_plans", "c_access", "c_health"]); expect(c.messages.map((m) => m.id)).not.toContain("opportunities");
  });
  it("follows the switch, the workspace, the feature and the own choice, in that order", () => {
    const f = (s: object, a: object = {}) => welcomeFor(cleanWelcome(s), { level: "admin", can: everything, ...a });
    expect(f({}).on).toBe(true); expect(f({ enabled: false }).on).toBe(false); expect(f({ workspaces: { admin: { on: false } } }).on).toBe(false); expect(f({}, { allowed: false }).on).toBe(false);
    expect(f({}, { choice: "off" })).toMatchObject({ on: false, mode: "off", choice: "off" }); expect(f({ start: "off" }, { choice: "short" })).toMatchObject({ on: true, mode: "short" });
    expect(f({ allowOwn: false }, { choice: "off" })).toMatchObject({ on: true, mode: "full", choice: null, mayChoose: false }); expect(f({}, { choice: "off", mayChoose: false }).on).toBe(true);
    expect(f({ elements: { story: false } }).stages).toEqual([]);
  });
});

describe("words and timing", () => {
  it("know the time of day", () => { expect([4, 5, 11, 12, 16, 17, 21, 22].map(dayPart)).toEqual(["night", "morning", "morning", "afternoon", "afternoon", "evening", "evening", "night"]); });
  it("do not repeat a message before others had their turn", () => {
    const p = welcomeFor(DEFAULT_WELCOME, { level: "member", can: everything }); let recent: string[] = [], last: string[] = []; const seen = new Set<string>();
    for (let i = 0; i < 40; i++) { const w = pickWelcome(p, 9, recent, () => (i * 0.37) % 1); expect(last.slice(0, 3)).not.toContain(w.message); last = [w.message, ...last]; seen.add(w.message); recent = w.recent; expect(w.message).not.toMatch(/Half the day|Working late/); }
    expect(seen.size).toBeGreaterThan(6);
  });
  it("follow the order of the Console when asked to", () => {
    const p = { order: "turn" as const, headlines: DEFAULT_WELCOME.headlines, messages: ["a", "b", "c"].map((id) => ({ id, text: id, part: "any" as const, own: false })) }; let recent: string[] = [];
    expect([0, 0, 0, 0].map(() => { const w = pickWelcome(p, 9, recent); recent = w.recent; return w.message; })).toEqual(["a", "b", "c", "a"]);
    expect(pickWelcome({ ...p, messages: [] }, 9).message).toBe("");
  });
  it("leave no gap when the name is unknown", () => {
    expect(nameParts("Good morning, {name}!", "Priya")).toEqual({ before: "Good morning, ", name: "Priya", after: "!" }); expect(nameParts("Good morning, {name}!", null).before).toBe("Good morning!");
    expect(nameParts("{name}, welcome back", null).before).toBe("welcome back"); expect(nameParts("Hello {name} and welcome", null).before).toBe("Hello and welcome"); expect(nameParts("Welcome", "Priya").before).toBe("Welcome");
  });
  it("stay within the length the Console set", () => {
    const t = welcomeTiming({ seconds: 8, mode: "full" }, 7); expect(t.logo + 7 * t.step + t.greet).toBeCloseTo(8); expect(t.step).toBeGreaterThan(0.45);
    expect(welcomeTiming({ seconds: 8, mode: "short" }, 7)).toMatchObject({ step: 0, total: 3.5 }); expect(welcomeTiming({ seconds: 3, mode: "full" }, 7).step).toBeGreaterThan(0);
  });
});
