import type { Metadata } from "next";
import { Rich } from "./Rich";
import { entryPath } from "@sampbidx/core";
import { entryMeta, getEntry, goneOrMoved, sitePage, text } from "@/lib/site";
import { Crumbs } from "./parts";

export async function textMeta(slug: string): Promise<Metadata> { const p = await getEntry("pages", slug); return p ? entryMeta("home", p, entryPath("PAGE", slug)) : {}; }
/** Privacy, terms and other pages of text. */
export async function TextPage({ slug }: { slug: string }) {
  await sitePage("text"); const p = await getEntry("pages", slug); if (!p) return goneOrMoved(entryPath("PAGE", slug)); const d = text(p, "updated");
  return <div className="s-wrap s-text"><Crumbs items={[{ name: text(p, "title"), path: entryPath("PAGE", slug) }]} /><h1>{text(p, "title")}</h1>{d && <p className="meta">Valid from <time dateTime={d}>{new Date(d).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" })}</time></p>}<Rich as="h2" text={text(p, "body")} /></div>;
}
