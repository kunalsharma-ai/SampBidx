import type { MetadataRoute } from "next";
import { SITE_ENTRY_PAGES, SITE_PAGES, entryPath, type SiteItem } from "@sampbidx/core";
import { getSite, siteUrl, text } from "@/lib/site";

export const dynamic = "force-dynamic";
const OF: Record<string, string> = { FEATURE_GROUP: "features", SOLUTION: "solutions", ARTICLE: "knowledge" };
/** Every page that search engines may list, with its pictures and the film. New pages of the Console appear by themselves; closed and hidden ones leave. */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const s = await getSite(); if (!s?.on || s.preview || s.settings.seo.index !== true) return [];
  const { seo, pages, film } = s.settings, pic = (x: SiteItem | undefined, k = "image") => (text(x, k) ? [siteUrl(text(x, k))] : []), screens = s.entries.SCREEN, section = s.entries.SECTION.find((x) => x.data.layout === "film");
  const newest = (...kinds: string[]) => kinds.flatMap((k) => s.entries[k] ?? []).map((x) => x.updated).sort().at(-1);
  const images: Record<string, string[]> = { home: [...screens.filter((x) => x.data.home === true), ...s.entries.WORKSPACE].flatMap((x) => pic(x)), tour: screens.flatMap((x) => pic(x)), how: s.entries.STEP.flatMap((x) => pic(x)) };
  const when: Record<string, string | undefined> = { home: newest("SECTION", "USP", "WORKSPACE", "SCREEN"), features: newest("FEATURE", "FEATURE_GROUP"), solutions: newest("SOLUTION"), how: newest("STEP"), tour: newest("SCREEN", "DEMO"), faq: newest("FAQ"), knowledge: newest("ARTICLE"), updates: newest("UPDATE") };
  const own = /\.(mp4|webm)(\?|$)/i.test(String(film.video)), at = (u: unknown) => (String(u).startsWith("/") ? siteUrl(String(u)) : String(u));
  return [
    ...SITE_PAGES.filter(([k]) => (k === "home" || pages[k] === true) && seo[`${k}Hide`] !== true).map(([k, path]) => ({ url: siteUrl(path), lastModified: when[k], priority: k === "home" ? 1 : 0.8, ...(images[k]?.length ? { images: [...new Set(images[k])] } : {}),
      ...(k === "home" && section && own ? { videos: [{ title: String(film.name), thumbnail_loc: at(film.image || "/site/share.png"), description: String(film.story || film.name).slice(0, 2000), content_loc: at(film.video), ...(Number(film.length) ? { duration: Math.floor(Number(film.length)) } : {}), publication_date: section.updated }] } : {}) })),
    ...Object.keys(SITE_ENTRY_PAGES).flatMap((kind) => (OF[kind] && pages[OF[kind]] !== true ? [] : s.entries[kind].filter((x) => x.data.hide !== true && !text(x, "canonical") && entryPath(kind, text(x, "slug"))).map((x) => {
      const img = kind === "FEATURE_GROUP" ? pic(screens.find((y) => y.key === x.data.screen)) : pic(x);
      return { url: siteUrl(entryPath(kind, text(x, "slug"))), lastModified: x.updated, priority: kind === "PAGE" ? 0.3 : kind === "ARTICLE" ? 0.6 : 0.8, ...(img.length ? { images: img } : {}) };
    }))),
  ];
}
