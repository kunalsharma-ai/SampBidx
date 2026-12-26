import type { MetadataRoute } from "next";
import { SITE_PAGES } from "@sampbidx/core";
import { address } from "@/components/site/TextPage";
import { getSite, siteUrl, text } from "@/lib/site";

export const dynamic = "force-dynamic";
/** Published public pages only. */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const s = await getSite(); if (!s?.on || s.preview || s.settings.seo.index !== true) return [];
  return [
    ...SITE_PAGES.filter(([k]) => k === "home" || s.settings.pages[k] === true).map(([k, path]) => ({ url: siteUrl(path), priority: k === "home" ? 1 : 0.8 })),
    ...(s.settings.pages.knowledge === true ? s.entries.ARTICLE.map((a) => ({ url: siteUrl(`/knowledge-base/${text(a, "slug")}`), lastModified: a.updated, priority: 0.6 })) : []),
    ...s.entries.PAGE.map((p) => ({ url: siteUrl(address(text(p, "slug"))), priority: 0.3 })),
  ];
}
