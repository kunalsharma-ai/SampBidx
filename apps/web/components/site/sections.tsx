import type { ReactNode } from "react";
import { ArrowRight, X as Cross, Check } from "lucide-react";
import type { SiteBundle, SiteButton, SiteFrame, SiteItem, SitePoint } from "@sampbidx/core";
import { AppMark } from "@/components/brand/AppBrand";
import { sampApp } from "@/lib/apps";
import { list, openHref, text } from "@/lib/site";
import { Hero, Strip } from "./Hero";
import { Demos, FaqList, HelpSearch, Showcase, Workflow, type Demo, type Screen, type Step } from "./interactive";
import { Buttons, Head, Icon, Points, SiteLink } from "./parts";
import { PlanCards } from "./Pricing";
import { Rich } from "./Rich";

export const toScreen = (x: SiteItem): Screen => ({ key: x.key, title: text(x, "title"), text: text(x, "text"), points: list(x, "points"), who: text(x, "who"), image: text(x, "image"), dark: text(x, "dark") });
export const toStep = (x: SiteItem): Step => ({ key: x.key, title: text(x, "title"), text: text(x, "text"), points: list(x, "points"), icon: text(x, "icon"), who: text(x, "who"), image: text(x, "image") });
export const toDemo = (x: SiteItem): Demo => ({ key: x.key, title: text(x, "title"), text: text(x, "text"), video: text(x, "video"), image: text(x, "image") || list<SiteFrame>(x, "frames")[0]?.image || "", frames: list<SiteFrame>(x, "frames") });
export const buttonsOf = (s: SiteBundle, e: SiteItem) => list<SiteButton>(e, "buttons").filter((b) => openHref(s, b.href));
export const faqItems = (l: SiteItem[]) => l.map((q) => ({ key: q.key, title: text(q, "title"), body: <Rich text={text(q, "text")} /> }));

/** Features that stand out, each with its own weight: the first one large, the others around it. */
export function FeatureGrid({ items }: { items: SiteItem[] }) {
  return <div className="s-grid">{items.map((f) => <article key={f.key} className="s-card"><span className="ic"><Icon name={text(f, "icon")} /></span><h3>{text(f, "title")}</h3><p>{text(f, "text")}</p></article>)}</div>;
}
export function Problems({ items }: { items: SiteItem[] }) {
  return <div className="s-problems">{items.map((u) => <article key={u.key}>{text(u, "image") && <img src={text(u, "image")} alt="" width={150} height={150} loading="lazy" className="s-float" />}<div><h3>{text(u, "title")}</h3><p className="was"><Cross aria-hidden /><span>{text(u, "problem")}</span></p><p className="now"><Check aria-hidden /><span>{text(u, "text")}</span></p></div></article>)}</div>;
}
export function Compare({ items }: { items: SiteItem[] }) {
  return <div className="s-compare" role="table" aria-label="Before and after"><div role="row" className="h"><span role="columnheader">Your work</span><span role="columnheader">Scattered files and mailboxes</span><span role="columnheader">With SampBidx</span></div>{items.map((c) => <div role="row" key={c.key}><b role="rowheader">{text(c, "title")}</b><span role="cell"><Cross aria-hidden />{text(c, "before")}</span><span role="cell" className="new"><Check aria-hidden />{text(c, "after")}</span></div>)}</div>;
}
export function Solutions({ items, short }: { items: SiteItem[]; short?: boolean }) {
  return short ? <div className="s-sols">{items.map((x) => <SiteLink key={x.key} href={`/solutions#${x.key}`}><Icon name={text(x, "icon")} className="size-6" /><b>{text(x, "title")}</b><span>{text(x, "text")}</span><ArrowRight className="size-5 go" aria-hidden /></SiteLink>)}</div>
    : <div className="s-solutions">{items.map((x, i) => <article key={x.key} id={x.key} className={i % 2 ? "flip" : ""}><div className="art">{text(x, "image") && <img src={text(x, "image")} alt="" width={560} height={450} loading={i ? "lazy" : "eager"} className="s-float" />}</div><div><span className="s-ic"><Icon name={text(x, "icon")} /></span><h2>{text(x, "title")}</h2><p>{text(x, "text")}</p><Points items={list(x, "points")} /></div></article>)}</div>;
}
function Family({ points }: { points: SitePoint[] }) {
  return <div className="s-family"><div className="hub"><span className="ring" aria-hidden /><span className="ring two" aria-hidden /><AppMark app="sampbidx" size={92} tile label="SampBidx" /></div><ul>{points.map((p) => { const a = sampApp(p.title); return <li key={p.title}>{a && <AppMark app={a} size={54} tile />}<div><b>{p.title}</b><p>{p.text}</p></div></li>; })}</ul></div>;
}
export function HelpShelves({ s }: { s: SiteBundle }) {
  const by = (k: string) => (s.entries.ARTICLE ?? []).filter((a) => a.data.category === k);
  return <div className="s-shelves">{(s.entries.ARTICLE_CATEGORY ?? []).filter((c) => by(c.key).length).map((c) => <article key={c.key}><div className="top"><span className="ic"><Icon name={text(c, "icon")} /></span><div><h3><SiteLink href={`/knowledge-base#${c.key}`}>{text(c, "title")}</SiteLink></h3><p>{text(c, "text")}</p></div></div><ul>{by(c.key).slice(0, 5).map((a) => <li key={a.key}><SiteLink href={`/knowledge-base/${text(a, "slug")}`}>{text(a, "title")}</SiteLink></li>)}</ul></article>)}</div>;
}

/** Which data a kind of section shows. A section without anything to show leaves the page. */
export function Section({ s, e, at }: { s: SiteBundle; e: SiteItem; at: number }) {
  const all = (k: string) => s.entries[k] ?? [], home = (k: string) => all(k).filter((x) => x.data.home === true), kind = text(e, "layout"), buttons = buttonsOf(s, e), points = list<SitePoint>(e, "points");
  const box = (inner: ReactNode, cls = "", center = false) => <section className={`s-sec ${kind} ${cls}`} id={kind}><div className="s-wrap"><div className="s-rise"><Head eyebrow={text(e, "eyebrow")} title={text(e, "title")} text={text(e, "text")} center={center} /></div><div className="s-rise">{inner}</div>{buttons.length > 0 && <Buttons items={buttons} center={center} />}</div></section>;
  switch (kind) {
    case "hero": { const x = all("SCREEN").find((y) => y.key === "screen-bid-dashboard") ?? home("SCREEN")[0]; return <Hero e={e} buttons={buttons} screen={x ? toScreen(x) : null} />; }
    case "strip": return points.length ? <Strip e={e} /> : null;
    case "showcase": return home("SCREEN").length ? box(<Showcase screens={home("SCREEN").map(toScreen)} />, "", true) : null;
    case "features": return home("FEATURE").length ? box(<FeatureGrid items={home("FEATURE")} />) : null;
    case "problems": return all("USP").length ? box(<Problems items={all("USP")} />) : null;
    case "workflow": return all("STEP").length ? box(<Workflow steps={all("STEP").map(toStep)} />, "night") : null;
    case "solutions": return all("SOLUTION").length && s.settings.pages.solutions === true ? box(<Solutions items={all("SOLUTION")} short />) : null;
    case "compare": return all("COMPARE").length ? box(<Compare items={all("COMPARE")} />, "tint", true) : null;
    case "demos": return home("DEMO").length ? box(<Demos demos={home("DEMO").map(toDemo)} />, "tint") : null;
    case "family": return points.length ? box(<Family points={points} />) : null;
    case "pricing": return s.settings.pages.pricing === true ? box(<PlanCards s={s} />, "tint", true) : null;
    case "faq": return home("FAQ").length ? box(<FaqList items={faqItems(home("FAQ"))} />, "narrow") : null;
    case "help": return all("ARTICLE").length ? box(<><HelpSearch /><HelpShelves s={s} /></>) : null;
    case "text": return <section className="s-sec textual" key={at}><div className="s-wrap split"><div><Head eyebrow={text(e, "eyebrow")} title={text(e, "title")} text={text(e, "text")} />{points.length > 0 && <Points items={points.map((p) => (p.text ? `${p.title}: ${p.text}` : p.title))} />}<Buttons items={buttons} /></div>{text(e, "image") && <img src={text(e, "image")} alt="" loading="lazy" width={560} height={450} />}</div></section>;
    case "closing": return <Closing title={text(e, "title")} text={text(e, "text")} image={text(e, "image")} buttons={buttons} />;
    default: return null;
  }
}
export function Closing({ title, text: t, image, buttons }: { title: string; text: string; image?: string; buttons: SiteButton[] }) {
  return <section className="s-closing"><div className="s-wrap"><div className="in"><div><h2>{title}</h2>{t && <p>{t}</p>}<Buttons items={buttons} big /></div>{image && <img src={image} alt="" width={300} height={300} loading="lazy" className="s-float" />}</div></div></section>;
}
/** The end of every inner page: the closing call of the homepage, so it is written once. */
export function PageEnd({ s }: { s: SiteBundle }) {
  const e = (s.entries.SECTION ?? []).find((x) => x.data.layout === "closing"); return e ? <Section s={s} e={e} at={0} /> : null;
}
