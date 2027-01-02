import type { Metadata } from "next";
import { Head, PageHero } from "@/components/site/parts";
import { Demos } from "@/components/site/interactive";
import { Gallery } from "@/components/site/showcase";
import { PageEnd, toDemo, toScreen } from "@/components/site/sections";
import { pageMeta, sitePage } from "@/lib/site";

export const generateMetadata = (): Promise<Metadata> => pageMeta("tour");
export default async function Page() {
  const s = await sitePage("tour");
  return <>
    <PageHero tone={4} crumbs={[{ name: "Product tour", path: "/product-tour" }]} title="Look around before you sign up" text="These are pictures of the real application. The company, the people and the figures in them are invented." />
    {s.entries.SCREEN.length > 0 && <section className="s-sec tint showcase"><div className="s-wrap"><h2 className="sr-only">Screens of SampBidx</h2><Gallery screens={s.entries.SCREEN.map(toScreen)} inner /></div></section>}
    {s.entries.DEMO.length > 0 && <section className="s-sec" id="demos"><div className="s-wrap"><Head title="Short walks through daily work" text="Press play and lean back, or step through the pictures yourself." /><Demos demos={s.entries.DEMO.map(toDemo)} /></div></section>}
    <PageEnd s={s} />
  </>;
}
