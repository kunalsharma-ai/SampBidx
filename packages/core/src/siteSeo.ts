import { SITE_PAGES, entryPath, siteKind, siteWords, type SiteData } from "./site";

/**
 * Search engines: one place that decides which title and description a page has, and one check that looks at all of
 * them. The website uses the first, the Console shows the second, so both always speak about the same thing.
 */
const s = (v: unknown) => (typeof v === "string" ? v.trim() : "");
const l = (v: unknown) => (Array.isArray(v) ? v.map(String) : []);
export const siteTitle = (title: string, name: string) => (title.includes(name) ? title : `${title} | ${name}`);
/** Title and description of an entry: its own words for search engines first, then what the page says anyway. */
export const entrySeo = (d: SiteData) => ({ title: s(d.seoTitle) || s(d.title), description: s(d.seoText) || s(d.summary) || s(d.text), focus: l(d.focus), hide: d.hide === true, canonical: s(d.canonical), image: s(d.social) });

export type SeoLevel = "bad" | "warn" | "tip";
export interface SeoProblem { level: SeoLevel; text: string }
export interface SeoPage { path: string; name: string; title: string; description: string; focus: string; listed: boolean; words: number | null; problems: SeoProblem[]; /** Where the Console changes it */ kind: string | null; id: string | null }
export interface SeoReport { pages: SeoPage[]; general: (SeoProblem & { part: string })[]; redirects: (SeoProblem & { id: string; from: string })[]; counts: Record<SeoLevel | "good", number> }
export interface SeoEntry { id: string; kind: string; key: string; data: SiteData }

/** Addresses outside the website that its links may point to. */
const OTHER = /^\/(login|signup|forgot-password|api\/|site\/)/;
const clean = (h: string) => h.split(/[?#]/)[0].replace(/(.)\/$/, "$1") || "/";
/** Every address on this website that a text or a button points to. */
export function innerLinks(d: unknown): string[] {
  const out: string[] = [], json = JSON.stringify(d) ?? "";
  for (const m of json.matchAll(/\]\((\/[^)\s]*)\)|"(?:href|to)":"(\/[^"]*)"/g)) out.push(m[1] ?? m[2]);
  return [...new Set(out)];
}

export function auditSite(x: { settings: Record<string, SiteData>; entries: SeoEntry[]; origin: string }): SeoReport {
  const { seo, pages: open, brand, contact, tracking } = x.settings, name = s(brand?.name) || "SampBidx", pages: SeoPage[] = [], from = new Map(x.entries.filter((e) => e.kind === "REDIRECT").map((e) => [clean(s(e.data.from)), e]));
  const add = (p: Omit<SeoPage, "problems">) => pages.push({ ...p, problems: [] });
  for (const [k, path, label] of SITE_PAGES) if (k === "home" || open[k] === true) add({ path, name: label, title: siteTitle(s(seo[`${k}Title`]), name), description: s(seo[`${k}Text`]), focus: l(seo[`${k}Focus`])[0] ?? "", listed: seo[`${k}Hide`] !== true, words: null, kind: null, id: null });
  const inPage: Record<string, string> = { FEATURE_GROUP: "features", SOLUTION: "solutions", ARTICLE: "knowledge" };
  for (const e of x.entries) {
    const path = entryPath(e.kind, s(e.data.slug)); if (!path || (inPage[e.kind] && open[inPage[e.kind]] !== true)) continue;
    const q = entrySeo(e.data); add({ path, name: s(e.data.title), title: siteTitle(q.title, name), description: q.description, focus: q.focus[0] ?? "", listed: !q.hide, words: siteWords(e.data).split(/\s+/).filter((w) => /\w/.test(w)).length, kind: e.kind, id: e.id });
  }
  const known = new Set(pages.map((p) => p.path)), legal = new Set(["/terms", "/privacy-policy"]);
  for (const p of pages) {
    const say = (level: SeoLevel, text: string) => p.problems.push({ level, text }), has = (t: string) => p.focus.toLowerCase().split(/\s+/).every((w) => t.toLowerCase().includes(w.replace(/(s|ing)$/, "")));
    const twin = (f: "title" | "description") => pages.find((o) => o !== p && o[f].toLowerCase() === p[f].toLowerCase());
    if (!p.title) say("bad", "The title is missing"); else if (twin("title")) say("bad", `The same title as ${twin("title")!.path}`);
    if (p.title.length > 65) say("warn", `The title has ${p.title.length} characters. Search results cut it after about 60.`); else if (p.title.length < 20) say("tip", "The title is very short");
    if (!p.description) say("bad", "The description is missing"); else if (twin("description")) say("bad", `The same description as ${twin("description")!.path}`);
    if (p.description.length > 170) say("warn", `The description has ${p.description.length} characters. Search results cut it after about 160.`); else if (p.description && p.description.length < 60) say("tip", "The description is short. 70 to 160 characters work best.");
    if (legal.has(p.path)) { /* nobody searches for these */ }
    else if (!p.focus) say("tip", "No main search term is set");
    else {
      const other = pages.find((o) => o !== p && o.focus.toLowerCase() === p.focus.toLowerCase()); if (other) say("warn", `${other.path} has the same main search term. Two pages then compete with each other.`);
      if (!has(p.title)) say("warn", `The title does not contain "${p.focus}"`); if (!has(p.description)) say("tip", `The description does not contain "${p.focus}"`);
    }
    if (p.words !== null && p.words < 120 && !legal.has(p.path)) say("warn", `Only ${p.words} words of text. Search engines rarely show such thin pages.`);
    if (!p.listed) say("tip", "Kept out of search engines on purpose");
    if (from.has(p.path)) say("bad", "A redirect with this address exists, but the page is open. The redirect has no effect.");
  }
  // Links in texts and buttons that lead nowhere
  for (const e of x.entries) for (const h of innerLinks(e.data)) {
    if (e.kind === "REDIRECT" && clean(h) === clean(s(e.data.from))) continue;
    const at = clean(h); if (known.has(at) || OTHER.test(at) || from.has(at)) continue;
    const path = entryPath(e.kind, s(e.data.slug)), p = pages.find((o) => o.path === path) ?? pages[0], k = siteKind(e.kind);
    p.problems.push({ level: "bad", text: `Broken link to ${h} in ${k?.one ?? e.kind}: ${s(e.data[k?.title ?? "title"])}` });
  }
  const redirects: SeoReport["redirects"] = [];
  for (const [at, e] of from) {
    const say = (level: SeoLevel, text: string) => redirects.push({ id: e.id, from: at, level, text }), to = s(e.data.to); if (!to.startsWith("/")) continue;
    const seen = new Set([at]); let now = clean(to), steps = 0; while (from.has(now) && !seen.has(now)) { seen.add(now); now = clean(s(from.get(now)!.data.to)); steps++; }
    if (seen.has(now)) say("bad", "Goes round in a circle"); else if (steps) say("warn", `Goes through ${steps} more redirect${steps > 1 ? "s" : ""}. Send it straight to ${now}.`); else if (!known.has(now) && !OTHER.test(now)) say("bad", `Leads to ${now}, which does not exist`);
  }
  const general: SeoReport["general"] = [], g = (level: SeoLevel, part: string, text: string) => general.push({ level, part, text });
  if (open.on !== true) g("bad", "pages", "The public website is switched off"); if (seo.index !== true) g("bad", "seo", "Search engines are asked not to list the website");
  if (!/^https:\/\//.test(x.origin)) g("warn", "", "The address of the website does not start with https. Search engines prefer secure addresses."); if (!s(seo.image)) g("warn", "seo", "No picture is set for shared links");
  if (!s(tracking?.google)) g("tip", "tracking", "Google Search Console is not connected, so you cannot see how the website does in Google"); if (!s(tracking?.bing)) g("tip", "tracking", "Bing Webmaster Tools is not connected");
  if (!s(tracking?.ga) && !s(tracking?.gtm)) g("tip", "tracking", "Visitors are not counted. Add a Google Analytics or Tag Manager number if you want figures."); if (!s(contact?.email) && !s(contact?.phone)) g("tip", "contact", "No public e-mail address or phone number is set. They help people and search engines to trust the website.");
  if (!Object.values(x.settings.social ?? {}).some(Boolean)) g("tip", "social", "No social media pages are linked");
  const counts = { bad: 0, warn: 0, tip: 0, good: 0 }; for (const p of pages) { const top = (["bad", "warn", "tip"] as const).find((v) => p.problems.some((q) => q.level === v)); counts[top ?? "good"]++; }
  return { pages, general, redirects, counts };
}
