import type { Metadata } from "next";
import { Head, Icon, PageHero, SiteLink } from "@/components/site/parts";
import { HelpSearch } from "@/components/site/interactive";
import { HelpShelves } from "@/components/site/sections";
import { openHref, pageMeta, sitePage, text } from "@/lib/site";

export const generateMetadata = (): Promise<Metadata> => pageMeta("help");
export default async function Page() {
  const s = await sitePage("help"), ask = s.entries.FAQ.filter((q) => q.data.home === true).slice(0, 6);
  const ways = [["/product-tour#demos", "zap", "Tutorials", "Guided demos of daily work"], ["/faq", "file-text", "FAQs", "Short answers to common questions"], ["/updates", "star", "Product updates", "What is new in SampBidx"], ["/contact?topic=support", "mail", "Contact support", "A person answers by e-mail"]].filter(([h]) => openHref(s, h));
  return <>
    <PageHero tone={2} crumbs={[{ name: "Help Centre", path: "/help" }]} title="How can we help?" text="Search by word or question. Every guide says who it is for and goes step by step."><HelpSearch />{ask.length > 0 && s.settings.pages.faq === true && <div className="s-chips">{ask.map((q) => <SiteLink key={q.key} href={`/faq#${q.key}`}>{text(q, "title")}</SiteLink>)}</div>}</PageHero>
    {s.settings.pages.knowledge === true && s.entries.ARTICLE.length > 0 && <section className="s-sec first"><div className="s-wrap"><Head title="Guides by topic" /><HelpShelves s={s} /></div></section>}
    <section className="s-sec tint"><div className="s-wrap"><Head title="Other ways to learn" /><div className="s-ways">{ways.map(([h, i, t, x]) => <SiteLink key={h} href={h}><span className="ic"><Icon name={i} /></span><b>{t}</b><small>{x}</small></SiteLink>)}</div></div></section>
  </>;
}
