import type { Metadata } from "next";
import { notFound } from "next/navigation";
import type { SiteStep } from "@sampbidx/core";
import { Icon, JsonLd, Shot, SiteLink, Window } from "@/components/site/parts";
import { Helpful } from "@/components/site/interactive";
import { Rich, plain } from "@/components/site/Rich";
import { getEntry, list, pageMeta, sitePage, siteUrl, text } from "@/lib/site";

type P = { params: Promise<{ slug: string }> };
const day = (d: string) => new Date(d).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
export async function generateMetadata({ params }: P): Promise<Metadata> {
  const { slug } = await params, a = await getEntry("articles", slug);
  return a ? pageMeta("knowledge", { title: text(a, "title"), description: text(a, "summary"), path: `/knowledge-base/${slug}`, type: "article" }) : {};
}
export default async function Article({ params }: P) {
  const { slug } = await params, s = await sitePage("knowledge"), a = await getEntry("articles", slug); if (!a) notFound();
  const steps = list<SiteStep>(a, "steps"), cat = s.entries.ARTICLE_CATEGORY.find((c) => c.key === text(a, "category")), same = s.entries.ARTICLE.filter((x) => x.data.category === text(a, "category")), related = list(a, "related").map((k) => s.entries.ARTICLE.find((x) => x.key === k)).filter((x) => !!x);
  return <>
    <JsonLd data={{ "@context": "https://schema.org", "@type": "TechArticle", headline: text(a, "title"), description: text(a, "summary"), dateModified: a.updated, url: siteUrl(`/knowledge-base/${slug}`), articleBody: plain([text(a, "intro"), ...steps.map((x) => `${x.title}. ${x.text}`), text(a, "outro")].join(" ")) }} />
    <div className="s-wrap s-article">
      <nav className="s-side" aria-label="Articles of this category">{cat && <h2><Icon name={text(cat, "icon")} className="size-4" />{text(cat, "title")}</h2>}{same.map((x) => <SiteLink key={x.key} href={`/knowledge-base/${text(x, "slug")}`} aria-current={x.key === a.key ? "page" : undefined}>{text(x, "title")}</SiteLink>)}</nav>
      <article>
        <p className="crumbs">{s.settings.pages.help === true && <><SiteLink href="/help">Help Centre</SiteLink><span aria-hidden>/</span></>}<SiteLink href="/knowledge-base">Knowledge base</SiteLink>{cat && <><span aria-hidden>/</span><SiteLink href={`/knowledge-base#${cat.key}`}>{text(cat, "title")}</SiteLink></>}</p>
        <h1>{text(a, "title")}</h1><p className="lead">{text(a, "summary")}</p><p className="meta">{text(a, "role") && <span>For: {text(a, "role")}</span>}<span>Last updated <time dateTime={a.updated}>{day(a.updated)}</time></span></p>
        {text(a, "image") && !steps.some((x) => x.image === text(a, "image")) && <Window><Shot src={text(a, "image")} alt={text(a, "title")} eager /></Window>}
        {text(a, "intro") && <Rich text={text(a, "intro")} />}
        {steps.length > 0 && <ol className="steps">{steps.map((x, i) => <li key={i}><h2>{x.title}</h2>{x.text && <Rich text={x.text} />}{x.image && <Window title={x.title}><Shot src={x.image} alt={`${x.title}: the screen in SampBidx`} /></Window>}</li>)}</ol>}
        {text(a, "outro") && <div className="s-tip"><Rich text={/^#{2,4} /.test(text(a, "outro")) ? text(a, "outro") : `### Good to know\n${text(a, "outro")}`} /></div>}
        <Helpful slug={slug} />
        {related.length > 0 && <div className="rel"><h2>Related articles</h2><div className="s-arts">{related.map((x) => <SiteLink key={x.key} href={`/knowledge-base/${text(x, "slug")}`}><b>{text(x, "title")}</b><span>{text(x, "summary")}</span></SiteLink>)}</div></div>}
      </article>
    </div>
  </>;
}
