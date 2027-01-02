import type { Metadata } from "next";
import { Icon, JsonLd, PageHero, SiteLink } from "@/components/site/parts";
import { FaqList, HelpSearch } from "@/components/site/interactive";
import { faqItems, PageEnd } from "@/components/site/sections";
import { plain } from "@/components/site/Rich";
import { pageMeta, sitePage, text } from "@/lib/site";

export const generateMetadata = (): Promise<Metadata> => pageMeta("faq");
export default async function Page() {
  const s = await sitePage("faq"), groups = s.entries.FAQ_CATEGORY.map((c) => ({ c, l: s.entries.FAQ.filter((q) => q.data.category === c.key) })).filter((x) => x.l.length);
  return <>
    <JsonLd data={{ "@context": "https://schema.org", "@type": "FAQPage", mainEntity: groups.flatMap((g) => g.l).map((q) => ({ "@type": "Question", name: text(q, "title"), acceptedAnswer: { "@type": "Answer", text: plain(text(q, "text")) } })) }} />
    <PageHero tone={2} crumbs={[{ name: "FAQs", path: "/faq" }]} title="Questions and answers about SampBidx" text="Search all questions and guides, or open a topic."><HelpSearch /></PageHero>
    <section className="s-sec first"><div className="s-wrap s-side"><nav aria-label="Topics">{groups.map(({ c }) => <a key={c.key} href={`#${c.key}`}><Icon name={text(c, "icon")} className="size-4" />{text(c, "title")}</a>)}</nav>
      <div>{groups.map(({ c, l }) => <div key={c.key} id={c.key} className="s-topic"><h2>{text(c, "title")}</h2><FaqList items={faqItems(l)} /></div>)}
        <div className="s-ask"><b>Didn&apos;t find what you&apos;re looking for?</b><p>Write to us. A person answers by e-mail.</p><SiteLink href="/contact?topic=support" className="s-btn main">Contact support</SiteLink></div></div></div></section>
    <PageEnd s={s} />
  </>;
}
