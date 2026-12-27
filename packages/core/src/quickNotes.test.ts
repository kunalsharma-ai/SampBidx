import { describe, expect, it } from "vitest";
import { cleanNoteDoc, cleanTags, nextReminder, noteDoc, noteSnippet, noteTasks, noteText, noteTitle, type NoteNode } from "./quickNotes";

const p = (text: string, marks?: NoteNode["marks"]): NoteNode => ({ type: "paragraph", content: [{ type: "text", text, ...(marks ? { marks } : {}) }] });

describe("Notes", () => {
  it("takes the title, or the first line with words", () => {
    expect(noteTitle("\n   \n  Call   Rita \nabout the price")).toBe("Call Rita");
    expect(noteTitle("Call Rita", " Kantar ")).toBe("Kantar");
    expect(noteSnippet("Call Rita\n\nabout the price\non Monday")).toBe("about the price on Monday");
    expect(noteSnippet("Call Rita\nabout", "", "Kantar")).toBe("Call Rita about");
    expect(noteSnippet("Title\nfirst\nthe büdget is 500", "BUDGET")).toBe("the büdget is 500");
  });
  it("turns text into a document and back", () => {
    expect(noteText(noteDoc("one\n\nthree"))).toBe("one\n\nthree");
    const table: NoteNode = { type: "doc", content: [{ type: "table", content: [{ type: "tableRow", content: [{ type: "tableHeader", content: [p("CPI")] }, { type: "tableCell", content: [p("4.50")] }] }] }, p("after")] };
    expect(noteText(table)).toBe("CPI | 4.50\nafter");
  });
  it("keeps what the editor knows and nothing a browser would run", () => {
    const bad = { type: "doc", evil: 1, content: [
      p("hi", [{ type: "bold" }, { type: "link", attrs: { href: "javascript:alert(1)" } }, { type: "highlight", attrs: { color: "#ffee00", onclick: "x" } }, { type: "textStyle", attrs: { color: "red;background:url(x)", fontSize: "18px" } }]),
      { type: "script", content: [p("x")] }, { type: "image", attrs: { src: "https://spy.example/p.png" } }, { type: "constructor" },
      { type: "image", attrs: { src: "/api/notes/11111111-1111-4111-8111-111111111111/files/22222222-2222-4222-8222-222222222222", onerror: "x" } },
    ] };
    expect(cleanNoteDoc(bad)).toEqual({ type: "doc", content: [
      { type: "paragraph", content: [{ type: "text", text: "hi", marks: [{ type: "bold" }, { type: "highlight", attrs: { color: "#ffee00" } }, { type: "textStyle", attrs: { fontSize: "18px" } }] }] },
      { type: "image", attrs: { src: "/api/notes/11111111-1111-4111-8111-111111111111/files/22222222-2222-4222-8222-222222222222" } },
    ] });
    for (const x of [null, "x", {}, { type: "paragraph" }, []]) expect(cleanNoteDoc(x)).toBeNull();
    expect(cleanNoteDoc({ type: "doc", content: [p("x".repeat(2_100_000))] })).toBeNull();
    const link = (href: string) => cleanNoteDoc({ type: "doc", content: [p("a", [{ type: "link", attrs: { href } }])] })!.content![0].content![0].marks?.length ?? 0;
    expect([link("https://a.example/b?c=1"), link("mailto:a@b.example"), link("/app/bids"), link("//evil.example"), link("data:text/html,x"), link(" javascript:x")]).toEqual([1, 1, 1, 0, 0, 0]);
  });
  it("counts checklists and tidies tags", () => {
    expect(noteTasks({ type: "doc", content: [{ type: "taskList", content: [{ type: "taskItem", attrs: { checked: true } }, { type: "taskItem", attrs: { checked: false } }] }] })).toEqual({ done: 1, all: 2 });
    expect(noteTasks(noteDoc("x"))).toBeNull();
    expect(cleanTags(["#UK", " uk", "Müller  GmbH", "", "#"])).toEqual(["UK", "Müller GmbH"]);
  });
  it("repeats a reminder at the same time of day, also over the change of the clocks and at the end of a month", () => {
    const next = (first: string, r: "daily" | "weekly" | "monthly", tz: string, after: string) => nextReminder(new Date(first), r, tz, new Date(after))!.toISOString();
    expect(next("2026-03-28T08:00:00Z", "daily", "Europe/Berlin", "2026-03-28T08:00:00Z")).toBe("2026-03-29T07:00:00.000Z");
    expect(next("2026-01-05T04:30:00Z", "weekly", "Asia/Kolkata", "2026-02-01T00:00:00Z")).toBe("2026-02-02T04:30:00.000Z");
    expect(next("2026-01-31T09:00:00Z", "monthly", "UTC", "2026-02-01T00:00:00Z")).toBe("2026-02-28T09:00:00.000Z");
    expect(next("2026-01-31T09:00:00Z", "monthly", "UTC", "2026-02-28T09:00:00Z")).toBe("2026-03-31T09:00:00.000Z");
    expect(next("2020-01-01T09:00:00Z", "daily", "UTC", "2026-06-10T10:00:00Z")).toBe("2026-06-11T09:00:00.000Z");
    expect(nextReminder(new Date(), "none", "UTC", new Date())).toBeNull();
  });
});
