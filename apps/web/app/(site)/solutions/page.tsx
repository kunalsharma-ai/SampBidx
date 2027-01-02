import type { Metadata } from "next";
import { Head, PageHero } from "@/components/site/parts";
import { Compare, PageEnd, Solutions } from "@/components/site/sections";
import { pageMeta, sitePage } from "@/lib/site";

export const generateMetadata = (): Promise<Metadata> => pageMeta("solutions");
export default async function Page() {
  const s = await sitePage("solutions");
  return <>
    <PageHero tone={2} crumbs={[{ name: "Solutions", path: "/solutions" }]} title="Bidding solutions for your industry and your role" text="A survey in ten countries and a monthly payroll have little in common. The form, the units, the prices and the terms of SampBidx follow what you sell." />
    <section className="s-sec"><div className="s-wrap"><Solutions s={s} items={s.entries.SOLUTION} /></div></section>
    {s.entries.COMPARE.length > 0 && <section className="s-sec tint"><div className="s-wrap"><Head title="What changes on the first day" /><Compare items={s.entries.COMPARE} /></div></section>}
    <PageEnd s={s} />
  </>;
}
