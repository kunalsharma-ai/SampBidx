import type { Metadata } from "next";
import { ArrowRight } from "lucide-react";
import { FeatList } from "@/components/site/Detail";
import { Icon, PageHero, Shot, SiteLink, Window } from "@/components/site/parts";
import { PageEnd, pathOf } from "@/components/site/sections";
import { pageMeta, sitePage, text } from "@/lib/site";

export const generateMetadata = (): Promise<Metadata> => pageMeta("features");
export default async function Features() {
  const s = await sitePage("features"), groups = s.entries.FEATURE_GROUP.map((g) => ({ g, items: s.entries.FEATURE.filter((f) => f.data.group === g.key), screen: s.entries.SCREEN.find((x) => x.key === g.data.screen) })).filter((x) => x.items.length);
  return <>
    <PageHero crumbs={[{ name: "Features", path: "/features" }]} title="Features for the whole life of a bid" text="What SampBidx does today, sorted by the kind of work. A feature that is not live is not on this page." />
    <nav className="s-jump" aria-label="Feature categories"><div className="s-wrap">{groups.map(({ g }) => <a key={g.key} href={`#${g.key}`}><Icon name={text(g, "icon")} className="size-4" />{text(g, "title")}</a>)}</div></nav>
    {groups.map(({ g, items, screen }, i) => { const own = pathOf("FEATURE_GROUP", g); return (
      <section key={g.key} id={g.key} className={`s-sec s-group ${i % 2 ? "tint" : ""}`}><div className="s-wrap">
        <div className={`top ${i % 2 ? "flip" : ""}`}><div className="s-head"><h2>{own ? <SiteLink href={own}>{text(g, "title")}</SiteLink> : text(g, "title")}</h2><p>{text(g, "text")}</p>{own && <SiteLink className="s-go" href={own}>More about {text(g, "title").toLowerCase()}<ArrowRight className="size-4" aria-hidden /></SiteLink>}</div>
          {screen && <div className="s-rise"><Window title={text(screen, "title")}><Shot src={text(screen, "image")} dark={text(screen, "dark")} alt={`${text(screen, "title")} in SampBidx`} sizes="(max-width: 900px) 94vw, 720px" /></Window></div>}</div>
        <FeatList items={items} />
      </div></section>); })}
    <PageEnd s={s} />
  </>;
}
