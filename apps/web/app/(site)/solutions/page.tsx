import type { Metadata } from "next";
import { Head, PageHero } from "@/components/site/parts";
import { Compare, PageEnd, Solutions } from "@/components/site/sections";
import { pageMeta, sitePage } from "@/lib/site";

export const generateMetadata = (): Promise<Metadata> => pageMeta("solutions");
export default async function Page() {
  const s = await sitePage("solutions");
  return <>
    <PageHero eyebrow="Solutions" title="The same bid looks different from every desk" text="An executive needs the next step, a manager the whole team, an owner the result. SampBidx gives each of them their own view of the same record." image="/art/prop-team.webp" />
    <section className="s-sec"><div className="s-wrap"><Solutions items={s.entries.SOLUTION} /></div></section>
    {s.entries.COMPARE.length > 0 && <section className="s-sec tint"><div className="s-wrap"><Head title="What changes on the first day" center /><Compare items={s.entries.COMPARE} /></div></section>}
    <PageEnd s={s} />
  </>;
}
