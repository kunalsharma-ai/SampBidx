import { describe, expect, it } from "vitest";
import { SITE_PAGES } from "./site";
import { auditSite, entrySeo, innerLinks, siteTitle, type SeoEntry } from "./siteSeo";

const text = "word ".repeat(150);
const page = (id: string, slug: string, data = {}): SeoEntry => ({ id, kind: "SOLUTION", key: id, data: { title: `Bid software for ${id} teams`, summary: `Bid software for ${id} teams that answer many requests every single week of the year.`, slug, body: text, focus: [`${id} teams`], ...data } });
const go = (id: string, from: string, to: string): SeoEntry => ({ id, kind: "REDIRECT", key: id, data: { from, to, type: "permanent" } });
const audit = (...entries: SeoEntry[]) => auditSite({ origin: "https://x.example", entries, settings: { brand: { name: "SampBidx" }, pages: { on: true, ...Object.fromEntries(SITE_PAGES.map(([k]) => [k, true])) }, seo: { index: true }, contact: {}, tracking: {} } });
const of = (r: ReturnType<typeof audit>, path: string) => r.pages.find((p) => p.path === path)!.problems.map((p) => p.text).join(" | ");

describe("search engines", () => {
  it("writes the name once into a title, and falls back to what the page says", () => {
    expect([siteTitle("Pricing", "SampBidx"), siteTitle("About SampBidx", "SampBidx")]).toEqual(["Pricing | SampBidx", "About SampBidx"]);
    expect(entrySeo({ title: "A", summary: "B" })).toMatchObject({ title: "A", description: "B", hide: false }); expect(entrySeo({ title: "A", seoTitle: "C", seoText: "D", hide: true })).toMatchObject({ title: "C", description: "D", hide: true });
  });
  it("finds links in texts and buttons, each once", () => expect(innerLinks({ a: "See [x](/faq) and [y](/faq)", b: [{ href: "/pricing" }, { href: "https://out.example" }] })).toEqual(["/faq", "/pricing"]));
  it("names thin pages, doubles and links that lead nowhere", () => {
    const r = audit(page("steel", "steel"), page("paper", "paper", { body: "Short.", title: "Bid software for steel teams" }), page("glass", "glass", { body: `${text} [gone](/nowhere)` }));
    expect(of(r, "/solutions/steel")).toContain("The same title as /solutions/paper"); expect(of(r, "/solutions/paper")).toContain("thin pages"); expect(of(r, "/solutions/glass")).toContain("Broken link to /nowhere");
  });
  it("follows redirects to their end", () => {
    const r = audit(page("steel", "steel"), go("1", "/a", "/b"), go("2", "/b", "/solutions/steel"), go("3", "/c", "/d"), go("4", "/d", "/c"), go("5", "/e", "/nowhere"));
    expect(Object.fromEntries(r.redirects.map((x) => [x.from, x.text.slice(0, 14)]))).toEqual({ "/a": "Goes through 1", "/c": "Goes round in ", "/d": "Goes round in ", "/e": "Leads to /nowh" });
  });
});
