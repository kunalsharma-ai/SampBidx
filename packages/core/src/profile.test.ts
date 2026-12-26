import { describe, expect, it } from "vitest";
import { DEFAULT_PRESENCE, resolvePresence, sanitizePresenceSettings } from "./presence";
import { ageOn, dobProblem, PRIVATE_FIELDS, profileCompletion, sanitizeProfile, viewProfile, type ProfileAccount } from "./profile";

const now = new Date("2026-12-26T12:00:00Z"), ago = (s: number) => new Date(now.getTime() - s * 1000), auto = { status: null, until: null };
const st = (sessions: [number, number][], manual: Parameters<typeof resolvePresence>[1] = auto) => resolvePresence(sessions.map(([b, a]) => ({ beatAt: ago(b), activeAt: ago(a) })), manual, DEFAULT_PRESENCE, now);

describe("presence", () => {
  it("is online while a session beats, away without activity and offline after the timeout", () => {
    expect(st([[10, 10]])).toBe("ONLINE"); expect(st([[10, 601]])).toBe("AWAY"); expect(st([[121, 0]])).toBe("OFFLINE"); expect(st([])).toBe("OFFLINE");
  });
  it("takes all sessions together", () => { expect(st([[500, 500], [5, 5]])).toBe("ONLINE"); expect(st([[5, 3000], [5, 20]])).toBe("ONLINE"); expect(st([[5, 3000], [500, 20]])).toBe("AWAY"); });
  it("keeps a status chosen by hand until its time is over", () => {
    expect(st([[5, 5]], { status: "BUSY", until: null })).toBe("BUSY"); expect(st([[5, 9000]], { status: "ONLINE", until: null })).toBe("ONLINE"); expect(st([[5, 5]], { status: "OFFLINE", until: null })).toBe("OFFLINE");
    expect(st([[5, 5]], { status: "MEETING", until: ago(1) })).toBe("ONLINE"); expect(st([[5, 5]], { status: "MEETING", until: ago(-60) })).toBe("MEETING"); expect(st([[999, 999]], { status: "BUSY", until: null })).toBe("OFFLINE");
  });
  it("keeps settings within sensible limits", () => { expect(sanitizePresenceSettings({ timeoutSeconds: 1, awayMinutes: 9999, scope: "X" })).toEqual({ timeoutSeconds: 90, awayMinutes: 240, scope: "ORG" }); expect(sanitizePresenceSettings(null)).toEqual(DEFAULT_PRESENCE); });
});

const acc: ProfileAccount = { id: "u1", name: "Asha Rao", email: "asha@x.example", phone: "+91 1", title: null, department: null, employeeCode: "E7", role: "MEMBER", team: null, workspace: "Org", photo: null, banner: null };
const full = { displayName: "Ash", dob: "1994-03-10", gender: "Woman", altPhone: "+91 2", country: "IN", state: "Goa", city: "Panaji", location: "Remote", about: { bio: "<p>Hello</p>" }, skills: [{ name: "SQL", level: 4 }, { name: "sql", level: 1 }] };

describe("profile", () => {
  it("counts full years", () => {
    expect(ageOn("2000-12-26", now)).toBe(26); expect(ageOn("2000-12-27", now)).toBe(25); expect(ageOn("2000-02-29", new Date("2025-02-28T10:00:00Z"))).toBe(24); expect(ageOn("2000-02-29", new Date("2025-03-01T10:00:00Z"))).toBe(25); expect(ageOn("")).toBeNull();
  });
  it("refuses impossible dates of birth", () => { expect(dobProblem("2025-02-30", now)).toMatch(/real/); expect(dobProblem("2030-01-01", now)).toMatch(/future/); expect(dobProblem("2020-01-01", now)).toMatch(/below/); expect(dobProblem("1994-03-10", now)).toBeNull(); });
  it("keeps every personal detail private by default", () => {
    const p = sanitizeProfile(full);
    for (const v of ["ORG", "TEAM"] as const) { const s = viewProfile(p, acc, v, now); expect(s.personal).toEqual({}); expect(JSON.stringify(s)).not.toMatch(/1994|Woman|\+91|Goa|Panaji|asha@|E7/); expect(s.about.bio).toContain("Hello"); }
    expect(Object.keys(viewProfile(p, acc, "SELF", now).personal).sort()).toEqual([...PRIVATE_FIELDS].sort());
  });
  it("shares single details with the team or everyone, and age without the date", () => {
    const p = sanitizeProfile({ ...full, visibility: { phone: "TEAM", age: "ORG", skills: "ME" } });
    expect(viewProfile(p, acc, "TEAM", now).personal).toEqual({ phone: "+91 1", age: "32" }); const o = viewProfile(p, acc, "ORG", now); expect(o.personal).toEqual({ age: "32" }); expect(o.skills).toEqual([]); expect(o.order).not.toContain("skills");
  });
  it("cleans what it is given", () => {
    const p = sanitizeProfile({ ...full, evil: 1, sections: { order: ["skills", "nope"], hidden: ["about"] }, look: { theme: "url(x)" }, lists: { experience: [{ title: "A", from: "2024-05", to: "2020-01" }, { org: "no title" }] } });
    expect(p.skills).toHaveLength(1); expect(p).not.toHaveProperty("evil"); expect(p.sections.order[0]).toBe("skills"); expect(p.sections.order).toHaveLength(11); expect(p.look.theme).toBe("violet"); expect(p.lists.experience).toHaveLength(1); expect(p.lists.experience[0].to).toBe("");
    expect(viewProfile(p, acc, "ORG").about).toEqual({});
    expect(sanitizeProfile(p)).toEqual(p);
  });
  it("scores completion up to 100", () => {
    expect(profileCompletion(sanitizeProfile({}), { phone: null, title: null, department: null, photo: null, banner: null }).percent).toBe(0);
    const e = [{ title: "x" }]; expect(profileCompletion(sanitizeProfile({ ...full, headline: "h", skills: [{ name: "a" }, { name: "b" }, { name: "c" }], lists: { experience: e, education: e, languages: e } }), { phone: "1", title: "t", department: "d", photo: "p", banner: "b" }).percent).toBe(100);
  });
});
