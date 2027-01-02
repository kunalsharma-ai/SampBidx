import type { ReactNode } from "react";
import { ArrowRight } from "lucide-react";
import { type SiteBundle, type SiteItem } from "@sampbidx/core";
import { list, openHref, text } from "@/lib/site";
import { siteUrl } from "@/lib/url";
import { FaqList } from "./interactive";
import { Buttons, Icon, JsonLd, PageHero, Points, SiteLink, Device, type Crumb } from "./parts";
import { Rich } from "./Rich";
import { PageEnd, faqItems } from "./sections";

const TONES = [1, 2, 3, 4] as const;
/** The page of one group of features or of one industry: the promise, the real screen, the text, and where to go next. */
export function Detail({ s, e, body, crumbs, path, image, dark, points, side, more, next }: { s: SiteBundle; e: SiteItem; body: string; crumbs: Crumb[]; path: string; image: string; dark?: string; points: string[]; side?: ReactNode; more?: ReactNode; next: { title: string; items: { name: string; text: string; path: string }[] }[] }) {
  const faqs = list(e, "faqs").map((k) => s.entries.FAQ.find((q) => q.key === k)).filter((x): x is SiteItem => !!x), name = text(e, "title"), title = text(e, "headline") || name;
  return <>
    <JsonLd data={{ "@context": "https://schema.org", "@type": "Service", name: title, serviceType: name, description: text(e, "seoText") || text(e, "text"), url: siteUrl(path), provider: { "@id": siteUrl("/#organization") } }} />
    <PageHero tone={TONES[[...path].reduce((n, c) => n + c.charCodeAt(0), 0) % 4]} crumbs={crumbs} title={title} text={text(e, "text")} aside={image ? <div className="pic"><Device src={image} dark={dark} eager alt={`${name} in SampBidx, shown with an invented company`} sizes="(max-width: 1320px) 94vw, 1240px" /></div> : undefined}>
      <Buttons items={[...(openHref(s, "/book-a-demo") && s.settings.forms.demo === true ? [{ label: "Book a Free Demo", href: "/book-a-demo", look: "main" as const }] : []), ...(openHref(s, "/signup") ? [{ label: "Create My Free Account", href: "/signup", look: "soft" as const }] : [])]} /></PageHero>
    <section className="s-sec"><div className="s-wrap s-read"><article><Rich as="h2" text={body} /></article><aside>{points.length > 0 && <><h2>At a glance</h2><Points items={points} /></>}{side}</aside></div></section>
    {more}
    {faqs.length > 0 && openHref(s, "/faq") && <section className="s-sec"><div className="s-wrap s-two"><div className="s-head"><h2>Questions we hear about this</h2><p><SiteLink href="/faq">All questions and answers</SiteLink></p></div><FaqList items={faqItems(faqs)} /></div></section>}
    {next.filter((n) => n.items.length).map((n) => <section key={n.title} className="s-sec tint"><div className="s-wrap"><div className="s-head"><h2>{n.title}</h2></div><div className="s-sols">{n.items.map((x) => <SiteLink key={x.path} href={x.path}><b>{x.name}</b><span>{x.text}</span><ArrowRight className="size-5 go" aria-hidden /></SiteLink>)}</div></div></section>)}
    <PageEnd s={s} />
  </>;
}
export const FeatList = ({ items }: { items: SiteItem[] }) => <div className="s-feats">{items.map((f) => <article key={f.key} id={f.key}><h3><Icon name={text(f, "icon")} />{text(f, "title")}</h3><p>{text(f, "text")}</p><Points items={list(f, "points")} /></article>)}</div>;
