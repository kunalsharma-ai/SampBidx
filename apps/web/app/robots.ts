import type { MetadataRoute } from "next";
import { getSite, siteUrl } from "@/lib/site";

export const dynamic = "force-dynamic";
/** The application and links with a token are nothing for search engines. The Console is not named here, because this file is public. */
export default async function robots(): Promise<MetadataRoute.Robots> {
  const s = await getSite();
  if (!s?.on || s.settings.seo.index !== true) return { rules: { userAgent: "*", disallow: "/" } };
  return { rules: { userAgent: "*", allow: ["/", "/api/public/site/media/"], disallow: ["/app/", "/api/", "/p/", "/f/", "/d/", "/v/", "/quote/", "/w/", "/client-workspace/", "/vendor-workspace/", "/activate", "/verify", "/create-password", "/reset-password"] }, sitemap: siteUrl("/sitemap.xml") };
}
