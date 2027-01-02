import type { Metadata } from "next";
import { Icon, PageHero, SiteLink } from "@/components/site/parts";
import { HelpSearch } from "@/components/site/interactive";
import { pageMeta, sitePage, text } from "@/lib/site";

export const generateMetadata = (): Promise<Metadata> => pageMeta("knowledge");
export default async function Page() {
  const s = await sitePage("knowledge"), groups = s.entries.ARTICLE_CATEGORY.map((c) => ({ c, l: s.entries.ARTICLE.filter((a) => a.data.category === c.key) })).filter((x) => x.l.length);
  return <>
    <PageHero tone={2} crumbs={[{ name: "Knowledge base", path: "/knowledge-base" }]} title="Bid management guides, step by step" text="What the words mean, what makes a bid succeed, and how each part of SampBidx works."><HelpSearch /></PageHero>
    <section className="s-sec first"><div className="s-wrap s-side"><nav aria-label="Categories">{groups.map(({ c }) => <a key={c.key} href={`#${c.key}`}><Icon name={text(c, "icon")} className="size-4" />{text(c, "title")}</a>)}</nav>
      <div>{groups.map(({ c, l }) => <div key={c.key} id={c.key} className="s-topic"><h2>{text(c, "title")}</h2><p>{text(c, "text")}</p><div className="s-arts">{l.map((a) => <SiteLink key={a.key} href={`/knowledge-base/${text(a, "slug")}`}><b>{text(a, "title")}</b><span>{text(a, "summary")}</span><small>{Number(a.data.stepCount) > 0 ? `${Number(a.data.stepCount)} steps` : "Overview"}{text(a, "role") ? ` · ${text(a, "role")}` : ""}</small></SiteLink>)}</div></div>)}</div></div></section>
  </>;
}
