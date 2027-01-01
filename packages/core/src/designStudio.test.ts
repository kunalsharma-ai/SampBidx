import { describe, expect, it } from "vitest";
import {
  APP_THEMES, DEFAULT_MAIL_TEMPLATES, DOC_KINDS, DOC_PLACEHOLDERS, EMAIL_ACTIVITIES, EMAIL_DESIGNS, FESTIVALS, MAIL_PLACEHOLDERS, MAIL_PLACEHOLDER_KEYS, OWN_EVENT_LOOK, activeOccurrence, buildDocSpec, buildEmailDoc, cleanDoc, cleanTheme, contrastRatio, docTexts, emailDocProblems,
  eventClashes, extractPlaceholders, festivalDate, fillDocText, nextChange, occurrence, renderEmailDoc, renderMailTemplate, switchDesign, templateProblems, themeLook, withComponents, type OrgEvent,
} from "./index";

const samples = Object.fromEntries(MAIL_PLACEHOLDERS.map((p) => [p.key, p.sample]));
describe("e-mail designs", () => {
  it("fills every activity in every design without leaving a placeholder behind", () => {
    for (const a of EMAIL_ACTIVITIES) for (const d of EMAIL_DESIGNS) {
      const doc = buildEmailDoc(a, d.key), html = renderEmailDoc(doc, { accent: "#0f766e" });
      expect(emailDocProblems(doc), `${a.key}/${d.key}`).toEqual([]); expect(templateProblems(a.subject, html), `${a.key}/${d.key}`).toEqual([]);
      const r = renderMailTemplate(a.subject, html, samples); expect([r.unknown, r.missing], `${a.key}/${d.key}`).toEqual([[], []]); expect(r.html).not.toContain("{{"); expect(r.subject).not.toContain("{{");
    }
  });
  it("differ in structure, not only in colour", () => {
    const a = EMAIL_ACTIVITIES.find((x) => x.key === "QUOTE_SUBMIT")!;
    const shape = (k: string) => renderEmailDoc(buildEmailDoc(a, k)).replace(/#[0-9a-f]{6}/gi, "").replace(/<style>.*?<\/style>/s, "").replace(/style="[^"]*"/g, "");
    expect(new Set(EMAIL_DESIGNS.map((d) => shape(d.key))).size).toBe(EMAIL_DESIGNS.length);
  });
  it("replaces only account e-mails that exist and keeps their codes and links", () => {
    for (const a of EMAIL_ACTIVITIES.filter((x) => x.systemKey)) { const base = DEFAULT_MAIL_TEMPLATES.find((d) => d.key === a.systemKey); expect(base, a.key).toBeTruthy(); const html = renderEmailDoc(buildEmailDoc(a, "minimal")); for (const k of ["activation_url", "reset_password_url", "verification_code"]) if (base!.html.includes(`{{${k}}}`)) expect(html, `${a.key} ${k}`).toContain(`{{${k}}}`); }
  });
  it("leaves out optional lines but stops when a needed value is missing", () => {
    const a = EMAIL_ACTIVITIES.find((x) => x.key === "RFQ_ACK")!; const html = renderEmailDoc(buildEmailDoc(a, "corporate"));
    const r = renderMailTemplate(a.subject, html, { ...samples, sample_size: "", bid_id: "" }); expect(r.html).not.toContain("Sample size"); expect(r.missing).toEqual(["bid_id"]);
    const reset = EMAIL_ACTIVITIES.find((x) => x.key === "SYS_RESET")!; expect(renderMailTemplate("x", renderEmailDoc(buildEmailDoc(reset, "animated")), { ...samples, reset_password_url: "" }).missing).toContain("reset_password_url");
  });
  it("keeps the content when the design changes, and updates linked components only", () => {
    const doc = buildEmailDoc(EMAIL_ACTIVITIES[0], "corporate"); expect(switchDesign(doc, "luxury").blocks).toEqual(doc.blocks);
    const own = { ...doc, blocks: [{ id: "a", kind: "note" as const, data: { html: "old" }, component: "c1" }, { id: "b", kind: "note" as const, data: { html: "mine" }, component: "c1", detached: true }] };
    const out = withComponents(own, { c1: { kind: "INFO_CARD", data: { block: { id: "x", kind: "note", data: { html: "new" } } } } }); expect(out.blocks.map((b) => b.data.html)).toEqual(["new", "mine"]);
  });
  it("does not let scripts or unsafe links in", () => {
    const doc = buildEmailDoc(EMAIL_ACTIVITIES[0], "minimal"); doc.blocks = [{ id: "a", kind: "text", data: { html: `<script>alert(1)</script><b onclick="x()">hi</b><a href="javascript:x()">y</a>` } }, { id: "b", kind: "button", data: { label: "Go", url: "javascript:alert(1)" } }];
    const html = renderEmailDoc(doc); expect(html).not.toMatch(/<script|onclick|javascript:/i); expect(emailDocProblems(doc).length).toBeGreaterThan(0);
  });
});
describe("conditions and fallbacks", () => {
  it("shows the right part", () => {
    const t = "{{#if recipient_type is vendor}}V{{else}}{{#if client_name}}C {{client_name}}{{/if}}{{/if}} {{bid_id|no number}}";
    expect(renderMailTemplate(t, "", { recipient_type: "vendor" }).subject).toBe("V no number"); expect(renderMailTemplate(t, "", { recipient_type: "client", client_name: "Orbit", bid_id: "B1" }).subject).toBe("C Orbit B1");
  });
  it("finds mistakes", () => { expect(templateProblems("{{nope}}", "{{#if bid_id}}x")).toHaveLength(2); expect(renderMailTemplate("a {{#if }} b", "", {}).unknown.length).toBeGreaterThan(0); });
  it("escapes values", () => { expect(renderMailTemplate("s", "{{client_name}}", { client_name: "<b>&" }).html).toBe("&lt;b&gt;&amp;"); });
});
describe("application themes", () => {
  it("are readable in both modes", () => {
    for (const t of APP_THEMES) for (const m of ["light", "dark"] as const) {
      const { vars: v } = themeLook(cleanTheme(t.spec), m); const n = `${t.key}/${m}`;
      expect(contrastRatio(v["--text"], v["--surface-solid"]), n).toBeGreaterThanOrEqual(7); expect(contrastRatio(v["--text"], v["--bg"]), n).toBeGreaterThanOrEqual(6); expect(contrastRatio(v["--muted"], v["--surface-solid"]), n).toBeGreaterThanOrEqual(4.5); expect(contrastRatio(v["--accent"], v["--surface-solid"]), n).toBeGreaterThanOrEqual(4.4);
      expect(contrastRatio(v["--sidebar-ink"], v["--sidebar-solid"]), n).toBeGreaterThanOrEqual(7); expect(contrastRatio(v["--button-ink"], v["--button-solid"]), n).toBeGreaterThanOrEqual(4);
    }
    expect(APP_THEMES).toHaveLength(22);
  });
  it("differ in more than colour", () => { const sig = APP_THEMES.map(({ spec: { colors: _c, ...s } }) => JSON.stringify(s)); expect(new Set(sig).size).toBe(APP_THEMES.length); });
  it("ignore nonsense", () => { const s = cleanTheme({ colors: { primary: "red;}" }, radius: 9999, card: "x", font: "evil" }); expect(s).toMatchObject({ radius: 36, card: "solid", font: "source" }); expect(cleanTheme({ font: "jakarta", headFont: "lora" })).toMatchObject({ font: "source", headFont: "serif" }); expect(s.colors.primary).toBe("#4f46e5"); });
});
const ev = (key: string | null, more: Partial<OrgEvent> = {}): OrgEvent => { const f = FESTIVALS.find((x) => x.key === key); return { id: key ?? "own", key, name: f?.name ?? "Own", category: f?.category ?? "ORGANISATION", region: "WORLD", enabled: true, annual: true, dates: {}, before: f?.before ?? 0, after: f?.after ?? 0, startTime: "00:00", endTime: "00:00", priority: f ? 100 : 400, effect: "", animation: true, look: f?.look ?? OWN_EVENT_LOOK, ...more }; };
describe("festival calendar", () => {
  it("has a look of its own for every festival, and no invented dates", () => {
    expect(new Set(FESTIVALS.map((f) => f.key)).size).toBe(FESTIVALS.length); expect(new Set(FESTIVALS.map((f) => JSON.stringify([f.look.colors, f.look.art, f.look.effect, f.look.pattern]))).size).toBe(FESTIVALS.length);
    const diwali = FESTIVALS.find((f) => f.key === "DIWALI")!; expect(festivalDate(diwali.rule, 2027)).toBe("2027-10-29"); expect(festivalDate(diwali.rule, 2031)).toBeNull(); expect(festivalDate({ nth: [8, 0, 1] }, 2027)).toBe("2027-08-01");
  });
  it("starts and ends in the organisation's time zone and returns to normal", () => {
    const x = [ev("INDEPENDENCE_DAY")]; const at = (s: string) => activeOccurrence(x, new Date(s), "Asia/Kolkata")?.event.key ?? null;
    expect(at("2027-08-14T18:29:59Z")).toBeNull(); expect(at("2027-08-14T18:30:00Z")).toBe("INDEPENDENCE_DAY"); expect(at("2027-08-15T18:29:59Z")).toBe("INDEPENDENCE_DAY"); expect(at("2027-08-15T18:30:00Z")).toBeNull();
    expect(nextChange(x, new Date("2027-08-15T00:00:00Z"), "Asia/Kolkata")?.toISOString()).toBe("2027-08-15T18:30:00.000Z");
  });
  it("shows one event only: the higher priority", () => {
    const own = ev(null, { dates: { 2027: "2027-12-25" } }); const all = [ev("CHRISTMAS"), own]; expect(activeOccurrence(all, new Date("2027-12-25T12:00:00Z"), "UTC")?.event.id).toBe("own"); expect(activeOccurrence(all, new Date("2027-12-26T12:00:00Z"), "UTC")?.event.key).toBe("CHRISTMAS");
    const c = eventClashes(all, new Date("2027-12-01"), new Date("2027-12-31"), "UTC"); expect(c).toHaveLength(1); expect(c[0].winner).toBe("own"); expect(eventClashes([ev("CHRISTMAS"), { ...own, priority: 100 }], new Date("2027-12-01"), new Date("2027-12-31"), "UTC")[0].winner).toBeNull();
  });
  it("crosses the end of the year, repeats own events and lets entered dates win", () => {
    expect(activeOccurrence([ev("NEW_YEARS_EVE", { after: 1 })], new Date("2028-01-01T10:00:00Z"), "UTC")?.year).toBe(2027);
    const own = ev(null, { dates: { 2026: "2026-05-04" } }); expect(occurrence(own, 2029, "UTC")?.day).toBe("2029-05-04"); expect(occurrence({ ...own, annual: false }, 2029, "UTC")).toBeNull(); expect(occurrence(ev("EID_AL_FITR", { dates: { 2027: "2027-03-11" } }), 2027, "UTC")).toMatchObject({ day: "2027-03-11", source: "entered" });
    expect(occurrence(ev("BAISAKHI"), 2028, "UTC")).toBeNull();
  });
});
describe("business documents", () => {
  it("use known placeholders and fill completely", () => {
    for (const k of DOC_KINDS) { const d = cleanDoc(buildDocSpec(k, "ocean")); for (const p of extractPlaceholders(docTexts(d))) expect(MAIL_PLACEHOLDER_KEYS.has(p) || DOC_PLACEHOLDERS.includes(p), `${k.key}: ${p}`).toBe(true); expect(fillDocText(docTexts(d), samples)).not.toContain("{{"); expect(fillDocText(docTexts(d), {})).not.toContain("{{"); }
  });
  it("uses a placeholder as the fallback of another", () => { expect(fillDocText("{{submission_date|{{today}}}}", { today: "1 Jan" })).toBe("1 Jan"); });
});
