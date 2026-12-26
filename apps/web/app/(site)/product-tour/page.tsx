import type { Metadata } from "next";
import { Head, PageHero, Shot } from "@/components/site/parts";
import { Demos, Showcase } from "@/components/site/interactive";
import { PageEnd, toDemo, toScreen } from "@/components/site/sections";
import { pageMeta, sitePage, text } from "@/lib/site";

export const generateMetadata = (): Promise<Metadata> => pageMeta("tour");
export default async function Page() {
  const s = await sitePage("tour");
  return <>
    <PageHero eyebrow="Product tour" title="Look around before you sign up" text="These are pictures of the real application. The company, the people and the figures in them are invented." image="/art/prop-analytics.webp" />
    {s.entries.SCREEN.length > 0 && <section className="s-sec showcase"><div className="s-wrap"><Showcase screens={s.entries.SCREEN.map(toScreen)} />
      <div className="s-thumbs">{s.entries.SCREEN.map((x) => <a key={x.key} href={`#${x.key}`}><Shot src={text(x, "image")} dark={text(x, "dark")} alt="" sizes="220px" /><b>{text(x, "title")}</b></a>)}</div></div></section>}
    {s.entries.DEMO.length > 0 && <section className="s-sec tint" id="demos"><div className="s-wrap"><Head eyebrow="Guided demos and videos" title="Short walks through daily work" text="Press play and lean back, or step through the pictures yourself." /><Demos demos={s.entries.DEMO.map(toDemo)} /></div></section>}
    <PageEnd s={s} />
  </>;
}
