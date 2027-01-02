import type { Metadata } from "next";
import { Head, PageHero } from "@/components/site/parts";
import { FaqList } from "@/components/site/interactive";
import { PlanCards, PlanTable } from "@/components/site/Pricing";
import { faqItems, PageEnd } from "@/components/site/sections";
import { pageMeta, sitePage } from "@/lib/site";

export const generateMetadata = (): Promise<Metadata> => pageMeta("pricing");
export default async function Page() {
  const s = await sitePage("pricing"), p = s.settings.pricing, faq = s.entries.FAQ.filter((q) => q.data.category === "faqs-billing");
  return <>
    <PageHero tone={3} crumbs={[{ name: "Pricing", path: "/pricing" }]} title={String(p.title)} text={String(p.text)} />
    <section className="s-sec first"><div className="s-wrap"><h2 className="sr-only">Plans</h2><PlanCards s={s} />{p.note ? <p className="s-note">{String(p.note)}</p> : null}</div></section>
    {s.plans.length > 0 && <section className="s-sec tint"><div className="s-wrap"><Head title="Everything in each plan" text="Limits and features come straight from the settings of the plans." /><PlanTable s={s} /></div></section>}
    {faq.length > 0 && <section className="s-sec narrow"><div className="s-wrap"><Head title="Questions about plans" /><FaqList items={faqItems(faq)} /></div></section>}
    <PageEnd s={s} />
  </>;
}
