import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Rich } from "./Rich";
import { getEntry, pageMeta, sitePage, text } from "@/lib/site";

export const address = (slug: string) => (slug === "terms" || slug === "privacy-policy" ? `/${slug}` : `/pages/${slug}`);
export async function textMeta(slug: string): Promise<Metadata> { const p = await getEntry("pages", slug); return p ? pageMeta("home", { title: text(p, "title"), description: text(p, "summary") || text(p, "title"), path: address(slug) }) : {}; }
/** Privacy, terms and other pages of text. */
export async function TextPage({ slug }: { slug: string }) {
  await sitePage("text"); const p = await getEntry("pages", slug); if (!p) notFound(); const d = text(p, "updated");
  return <div className="s-wrap s-text"><h1>{text(p, "title")}</h1>{d && <p className="meta">Valid from <time dateTime={d}>{new Date(d).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" })}</time></p>}<Rich text={text(p, "body")} /></div>;
}
