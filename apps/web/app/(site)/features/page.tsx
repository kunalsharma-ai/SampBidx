import type { Metadata } from "next";
import { Icon, PageHero, Points, Shot, SiteLink, Window } from "@/components/site/parts";
import { PageEnd } from "@/components/site/sections";
import { list, pageMeta, sitePage, text } from "@/lib/site";

export const generateMetadata = (): Promise<Metadata> => pageMeta("features");
export default async function Features() {
  const s = await sitePage("features"), groups = s.entries.FEATURE_GROUP.map((g) => ({ g, items: s.entries.FEATURE.filter((f) => f.data.group === g.key), screen: s.entries.SCREEN.find((x) => x.key === g.data.screen) })).filter((x) => x.items.length);
  return <>
    <PageHero eyebrow="Features" title="From the first request to the last invoice" text="What SampBidx does today, sorted by the kind of work. A feature that is not live is not on this page." image="/art/prop-bids.webp" />
    <nav className="s-jump" aria-label="Feature categories"><div className="s-wrap">{groups.map(({ g }) => <a key={g.key} href={`#${g.key}`}><Icon name={text(g, "icon")} className="size-4" />{text(g, "title")}</a>)}</div></nav>
    {groups.map(({ g, items, screen }, i) => (
      <section key={g.key} id={g.key} className={`s-sec s-group ${i % 2 ? "tint" : ""}`}><div className="s-wrap">
        <div className={`top ${i % 2 ? "flip" : ""}`}><div className="s-head"><img src={text(g, "image")} alt="" width={104} height={104} loading="lazy" /><h2>{text(g, "title")}</h2><p>{text(g, "text")}</p>{screen && s.settings.pages.tour === true && <SiteLink className="s-more" href={`/product-tour#${screen.key}`}>See this screen in the tour</SiteLink>}</div>
          {screen && <div className="s-rise"><Window title={text(screen, "title")}><Shot src={text(screen, "image")} dark={text(screen, "dark")} alt={`${text(screen, "title")} in SampBidx`} sizes="(max-width: 900px) 94vw, 640px" /></Window></div>}</div>
        <div className="s-feats">{items.map((f) => <article key={f.key} id={f.key}><h3><Icon name={text(f, "icon")} />{text(f, "title")}</h3><p>{text(f, "text")}</p><Points items={list(f, "points")} /></article>)}</div>
      </div></section>
    ))}
    <PageEnd s={s} />
  </>;
}
