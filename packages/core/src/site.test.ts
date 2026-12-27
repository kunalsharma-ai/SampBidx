import { describe, expect, it } from "vitest";
import { cleanSite, matchScore, safeHref, safeImage, searchWords, siteKind, SITE_KINDS, SITE_SETTINGS } from "./site";

describe("public website content", () => {
  it("lets only harmless addresses through", () => {
    for (const h of ["/pricing", "/contact?topic=demo", "#plans", "https://example.com/a", "mailto:a@b.example", "tel:+44 20 1234"]) expect(safeHref(h)).toBe(h);
    for (const h of ["javascript:alert(1)", " JaVaScript:alert(1)", "//evil.example", "/\\evil.example", "data:text/html,x", "vbscript:x", "ftp://a", "", null, 5]) expect(safeHref(h)).toBe("");
  });
  it("takes pictures from the website only", () => {
    for (const h of ["/site/screens/clients.webp", "/art/prop-bids.webp", "/api/public/site/media/0f9a-11"]) expect(safeImage(h)).toBe(h);
    for (const h of ["https://x.example/a.png", "/site/../secret.png", "/api/files/1", "/site/a.png?x=1", "data:image/png;base64,AA"]) expect(safeImage(h)).toBe("");
  });
  it("drops unknown fields, trims lists and names what is missing", () => {
    const k = siteKind("FAQ")!; const r = cleanSite(k.fields, { title: "  Why?  ", related: ["a", "a", "b"], home: "yes", hack: 1 });
    expect(r.data).toMatchObject({ title: "Why?", related: ["a", "b"], home: false }); expect(r.data).not.toHaveProperty("hack"); expect(r.problems.map((p) => p.path)).toEqual(["text", "category"]);
  });
  it("makes readable addresses", () => { expect(cleanSite(siteKind("PAGE")!.fields, { slug: " Über uns & Mehr! " }).data.slug).toBe("uber-uns-mehr"); });
  it("finds different forms of a word and stays silent on strangers", () => {
    expect(searchWords("assigning quotations")).toEqual(searchWords("assign quotation"));
    const doc = { title: "How do I assign bids to team members?", keywords: "reassign delegate", text: "Open the bid and choose Reassign." };
    expect(matchScore("assigning a bid", doc)).toBeGreaterThan(5); expect(matchScore("weather tomorrow in Paris", doc)).toBe(0); expect(matchScore("??", doc)).toBe(0);
  });
  it("describes every kind and group once", () => { for (const l of [SITE_KINDS, SITE_SETTINGS]) { expect(new Set(l.map((x) => x.key)).size).toBe(l.length); for (const x of l) expect(new Set(x.fields.map((f) => f.key)).size, x.key).toBe(x.fields.length); } });
});
