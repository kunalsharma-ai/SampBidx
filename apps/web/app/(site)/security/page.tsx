import type { Metadata } from "next";
import { PageHero } from "@/components/site/parts";
import { PageEnd } from "@/components/site/sections";
import { Rich } from "@/components/site/Rich";
import { Sight } from "@/components/site/Sight";
import { entryMeta, getEntry, goneOrMoved, sitePage, text } from "@/lib/site";

export async function generateMetadata(): Promise<Metadata> { const e = await getEntry("pages", "security"); return e ? entryMeta("home", e, "/security") : {}; }
export default async function Page() {
  const s = await sitePage("text"), e = await getEntry("pages", "security"); if (!e) return goneOrMoved("/security");
  return <>
    <PageHero tone={4} crumbs={[{ name: text(e, "title"), path: "/security" }]} title={text(e, "headline") || "Everyone sees their part, and only that"} text={text(e, "summary")} />
    <section className="s-sec"><div className="s-wrap"><div className="s-head"><h2>One quotation, four pairs of eyes</h2><p>Choose who is looking. Example with invented numbers.</p></div><Sight /></div></section>
    <section className="s-sec tint"><div className="s-wrap s-rules"><Rich as="h2" text={text(e, "body")} /></div></section>
    <PageEnd s={s} />
  </>;
}
