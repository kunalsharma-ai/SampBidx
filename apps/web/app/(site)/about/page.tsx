import type { Metadata } from "next";
import { Buttons, JsonLd, PageHero, Shot, SiteLink, Window } from "@/components/site/parts";
import { PageEnd } from "@/components/site/sections";
import { Rich } from "@/components/site/Rich";
import { entryMeta, getEntry, goneOrMoved, openHref, sitePage, siteUrl, text } from "@/lib/site";

export async function generateMetadata(): Promise<Metadata> { const e = await getEntry("pages", "about"); return e ? entryMeta("home", e, "/about") : {}; }
export default async function Page() {
  const s = await sitePage("text"), e = await getEntry("pages", "about"); if (!e) return goneOrMoved("/about");
  const x = s.entries.SCREEN.find((y) => y.key === "screen-super-home") ?? s.entries.SCREEN[0], apps = s.entries.APP.filter((a) => text(a, "href") && text(a, "app") !== "sampbidx");
  return <>
    <JsonLd data={{ "@context": "https://schema.org", "@type": "AboutPage", name: text(e, "title"), url: siteUrl("/about"), about: { "@id": siteUrl("/#organization") } }} />
    <PageHero crumbs={[{ name: text(e, "title"), path: "/about" }]} title={text(e, "headline") || text(e, "title")} text={text(e, "summary")} aside={x && <div className="pic"><Window title={text(x, "title")}><Shot src={text(x, "image")} dark={text(x, "dark")} alt={`${text(x, "title")} of SampBidx, shown with an invented company`} eager sizes="(max-width: 1320px) 94vw, 1240px" /></Window></div>}>
      <Buttons items={[{ label: "Book a Free Demo", href: "/book-a-demo", look: "main" as const }, { label: "See all features", href: "/features", look: "soft" as const }].filter((b) => openHref(s, b.href))} /></PageHero>
    <section className="s-sec"><div className="s-wrap s-read"><article><Rich as="h2" text={text(e, "body")} /></article><aside>{apps.length > 0 && <><h2>The Samp family</h2><ul className="links">{apps.map((a) => <li key={a.key}><SiteLink href={text(a, "href")}>{text(a, "title")}</SiteLink></li>)}</ul></>}</aside></div></section>
    <PageEnd s={s} />
  </>;
}
