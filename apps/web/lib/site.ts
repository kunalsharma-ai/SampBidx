import { cache } from "react";
import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import type { Metadata } from "next";
import { SITE_PAGES, type SiteBundle, type SiteItem } from "@sampbidx/core";

/** Server side of the public website: everything comes from the API, which hands out published content only. */
const API = process.env.API_URL ?? "http://localhost:4000";
const WEB = process.env.WEB_ORIGIN ?? process.env.NEXT_PUBLIC_WEB_ORIGIN ?? "https://sampbidx.sampledge.com";
export const siteUrl = (path = "/") => new URL(path, WEB).toString();

async function read<T>(path: string): Promise<T | null> {
  const token = (await cookies()).get("sbx-site-preview")?.value;
  const r = await fetch(`${API}/api/public/site${path}`, { cache: "no-store", signal: AbortSignal.timeout(8000), headers: token ? { "x-site-preview": token } : {} });
  if (r.status === 404) return null;
  if (!r.ok) throw new Error(`Website content: ${r.status}`);
  return (await r.json()) as T;
}
/** One request per page view, however many parts of the page ask. null while the API cannot be reached. */
export const getSite = cache(async (): Promise<SiteBundle | null> => { try { return await read<SiteBundle>(""); } catch { return null; } });
export const getEntry = cache((what: "articles" | "pages", slug: string) => (/^[a-z0-9-]{1,100}$/.test(slug) ? read<SiteItem>(`/${what}/${slug}`).catch(() => null) : Promise.resolve(null)));

export type PageKey = (typeof SITE_PAGES)[number][0];
/** The content for one page. With the website switched off, the address leads to the sign-in page as it did before. */
export async function sitePage(key: PageKey | "text"): Promise<SiteBundle> {
  const s = await getSite();
  if (!s) throw new Error("The website content could not be loaded");
  if (!s.on && !s.preview) { if (key === "home") redirect("/login"); notFound(); }
  if (key !== "home" && key !== "text" && s.settings.pages[key] !== true) notFound();
  return s;
}

export async function pageMeta(key: PageKey, more: Partial<{ title: string; description: string; path: string; image: string; type: "article" }> = {}): Promise<Metadata> {
  const s = await getSite(); if (!s) return {};
  const seo = s.settings.seo, title = more.title ?? String(seo[`${key}Title`]), description = more.description ?? String(seo[`${key}Text`]), path = more.path ?? SITE_PAGES.find((p) => p[0] === key)![1];
  const name = String(s.settings.brand.name), image = more.image || String(seo.image || "/site/share.png"), full = title.includes(name) ? title : `${title} | ${name}`;
  return {
    metadataBase: new URL(WEB), title: { absolute: full }, description, alternates: { canonical: path }, robots: s.on && seo.index === true && !s.preview ? { index: true, follow: true } : { index: false, follow: false },
    openGraph: { title: full, description, url: path, siteName: name, type: more.type ?? "website", images: [image] }, twitter: { card: "summary_large_image", title: full, description, images: [image] },
  };
}

// ---------- Small readers for entries, so pages do not repeat the casts ----------
export const text = (i: SiteItem | undefined, k: string) => (typeof i?.data[k] === "string" ? (i.data[k] as string) : "");
export const list = <T = string>(i: SiteItem | undefined, k: string) => (Array.isArray(i?.data[k]) ? (i.data[k] as T[]) : []);
/** Links to closed pages, and to the sign-up while it is closed, are left out everywhere. */
export function openHref(s: SiteBundle, href: string): boolean {
  if (/^\/signup(\/|\?|#|$)/.test(href)) return s.signup && s.settings.buttons.showSignup === true;
  const p = SITE_PAGES.find(([, path]) => path !== "/" && (href === path || href.startsWith(`${path}?`) || href.startsWith(`${path}#`) || href.startsWith(`${path}/`)));
  return !p || s.settings.pages[p[0]] === true;
}
