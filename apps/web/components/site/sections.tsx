import type { ReactNode } from "react";
import { ArrowRight, ArrowUpRight, X as Cross, Check } from "lucide-react";
import { SITE_ENTRY_PAGES, entryPath, type SiteBundle, type SiteButton, type SiteFrame, type SiteItem, type SitePoint } from "@sampbidx/core";
import { AppMark } from "@/components/brand/AppBrand";
import { sampApp, type SampApp } from "@/lib/apps";
import { list, openHref, text } from "@/lib/site";
import { siteUrl } from "@/lib/url";
import { Film, type FilmData } from "./Film";
import { Demos, FaqList, HelpSearch, Workflow, type Demo, type Step } from "./interactive";
import { Buttons, Crop, Head, Icon, JsonLd, Points, SiteLink, Window, Shot } from "./parts";
import { PlanCards } from "./Pricing";
import { Rich } from "./Rich";
import { Gallery, HeroStage, UspIndex, type Screen, type Usp } from "./showcase";

const num = (i: SiteItem, k: string, or: number) => (typeof i.data[k] === "number" ? (i.data[k] as number) : or);
export const toScreen = (x: SiteItem): Screen => ({ key: x.key, title: text(x, "title"), text: text(x, "text"), points: list(x, "points"), who: text(x, "who"), image: text(x, "image"), dark: text(x, "dark"), tone: text(x, "tone") });
export const toStep = (x: SiteItem): Step => ({ key: x.key, title: text(x, "title"), text: text(x, "text"), points: list(x, "points"), icon: text(x, "icon"), who: text(x, "who"), image: text(x, "image") });
export const toDemo = (x: SiteItem): Demo => ({ key: x.key, title: text(x, "title"), text: text(x, "text"), video: text(x, "video"), image: text(x, "image") || list<SiteFrame>(x, "frames")[0]?.image || "", frames: list<SiteFrame>(x, "frames") });
const toUsp = (s: SiteBundle, x: SiteItem): Usp => ({ key: x.key, title: text(x, "title"), text: text(x, "text"), problem: text(x, "problem"), points: list(x, "points"), icon: text(x, "icon"), image: text(x, "image"), x: num(x, "x", 50), y: num(x, "y", 40), zoom: num(x, "zoom", 120), href: openHref(s, text(x, "href")) ? text(x, "href") : "" });
export const buttonsOf = (s: SiteBundle, e: SiteItem) => list<SiteButton>(e, "buttons").filter((b) => openHref(s, b.href));
export const faqItems = (l: SiteItem[]) => l.map((q) => ({ key: q.key, title: text(q, "title"), body: <Rich text={text(q, "text")} /> }));
/** Where an entry opens, or nothing when it has no page of its own. */
export const pathOf = (kind: keyof typeof SITE_ENTRY_PAGES & string, e: SiteItem) => entryPath(kind, text(e, "slug"));

// ---------- Opening ----------
/** The start pages of three people, in the order of the workspaces. */
const ROLES = [["screen-super-home", "Super Admin"], ["screen-manager-home", "Bid Manager"], ["screen-exec-home", "Bid Executive"]] as const;
function Hero({ s, e, buttons }: { s: SiteBundle; e: SiteItem; buttons: SiteButton[] }) {
  const all = s.entries.SCREEN ?? [], three = ROLES.flatMap(([k, role]) => { const x = all.find((y) => y.key === k); return x ? [{ ...toScreen(x), role }] : []; }), lines = text(e, "title").split(/(?<=[.!?])\s+/), own = text(e, "image");
  const first = three.length ? three : all.slice(0, 1).map((x) => ({ ...toScreen(x), role: text(x, "title") })), screens = own ? [{ ...first[0], key: "own", title: "Workspace", image: own, dark: "", role: "Workspace" }] : first;
  return (
    <section className="s-hero">
      <div className="s-wrap top">
        {text(e, "eyebrow") && <p className="s-eyebrow">{text(e, "eyebrow")}</p>}
        <h1>{lines.map((l, i) => <span key={l} className="line"><span style={{ animationDelay: `${i * 90}ms` }}>{l}</span> </span>)}</h1>
        <div className="lead"><p>{text(e, "text")}</p><Buttons items={buttons.filter((b) => b.look !== "plain")} big /><Buttons items={buttons.filter((b) => b.look === "plain")} /></div>
      </div>
      <div className="floor"><img src="/site/film/wall.webp" alt="" width={1920} height={1080} className="in-light" fetchPriority="low" /><div className="s-wrap"><HeroStage screens={screens} /></div></div>
    </section>
  );
}
const Strip = ({ e }: { e: SiteItem }) => <section className="s-facts" aria-label={text(e, "title")}><dl className="s-wrap">{list<SitePoint>(e, "points").map((p) => <div key={p.title}><dt>{p.title}</dt><dd>{p.text}</dd></div>)}</dl></section>;

// ---------- Film ----------
export const filmOf = (s: SiteBundle): FilmData => { const f = s.settings.film ?? {}, t = (k: string) => String(f[k] ?? ""); return { video: t("video"), small: t("small"), image: t("image"), name: t("name"), length: Number(f.length) || 0, story: t("story") }; };
/** The film for search engines. Only a film that stands on this website can be described as a file. */
function FilmFacts({ s, e }: { s: SiteBundle; e: SiteItem }) {
  const f = filmOf(s), abs = (u: string) => (u.startsWith("/") ? siteUrl(u) : u);
  return <JsonLd data={{ "@context": "https://schema.org", "@type": "VideoObject", name: f.name, description: f.story || text(e, "text") || f.name, thumbnailUrl: [abs(f.image || "/site/share.png")], uploadDate: e.updated, ...(f.length ? { duration: `PT${Math.floor(f.length)}S` } : {}), ...(/\.(mp4|webm)(\?|$)/i.test(f.video) ? { contentUrl: abs(f.video) } : { embedUrl: abs(f.video) }) }} />;
}

// ---------- Modules ----------
/** Every module has a composition of its own; the second picture exists only for the modules that need one. */
const LOOK: Record<string, number> = { "group-bids": 0, "group-quotes": 1, "group-vendors": 2, "group-clients": 3, "group-team": 4, "group-insight": 5 };
const SECOND: Record<string, string> = { "group-clients": "screen-client-360", "group-quotes": "screen-bid-pdf", "group-team": "screen-leaderboard" };
function Modules({ s }: { s: SiteBundle }) {
  const of = (k: string) => (s.entries.SCREEN ?? []).find((x) => x.key === k), groups = (s.entries.FEATURE_GROUP ?? []).filter((g) => g.data.module === true);
  return <div className="s-modules">{groups.map((g, i) => {
    const one = of(text(g, "screen")), two = of(SECOND[g.key] ?? ""), feats = (s.entries.FEATURE ?? []).filter((f) => f.data.group === g.key).slice(0, 4), to = openHref(s, "/features") ? pathOf("FEATURE_GROUP", g) || `/features#${g.key}` : "", name = text(g, "title");
    const pic = (x: SiteItem | undefined, cls: string, look: [number, number, number]) => x && <Crop className={cls} src={text(x, "image")} dark={text(x, "dark")} x={look[0]} y={look[1]} zoom={look[2]} alt={`${text(x, "title")} in SampBidx`} />;
    const m = LOOK[g.key] ?? i % 6;
    return <article key={g.key} className={`mod m${m}`}>
      <div className="txt"><h3><Icon name={text(g, "icon")} className="size-6" />{name}</h3><p>{text(g, "text")}</p><ul>{feats.map((f) => <li key={f.key}>{text(f, "title")}</li>)}</ul>{to && <SiteLink href={to} className="s-go">Explore {name}<ArrowRight className="size-4" aria-hidden /></SiteLink>}</div>
      <div className="art">{pic(one, "a", m === 2 ? [60, 62, 125] : m === 3 ? [64, 55, 135] : [60, 30, 125])}{pic(two, "b", g.key === "group-quotes" ? [52, 40, 170] : [70, 45, 170])}</div>
    </article>;
  })}</div>;
}

// ---------- Industries, ecosystem ----------
export function Solutions({ s, items, short }: { s: SiteBundle; items: SiteItem[]; short?: boolean }) {
  const ind = items.filter((x) => text(x, "type") === "industry"), roles = items.filter((x) => text(x, "type") !== "industry"), go = (x: SiteItem) => pathOf("SOLUTION", x) || `/solutions#${x.key}`;
  return <>
    <div className="s-sols">{ind.map((x) => <SiteLink key={x.key} href={go(x)}><b>{text(x, "title")}</b><span>{text(x, "text")}</span><ArrowRight className="size-5 go" aria-hidden /></SiteLink>)}</div>
    {roles.length > 0 && (short ? <p className="s-also">And for the people behind the bids: {roles.map((x, i) => <span key={x.key}>{i > 0 && (i === roles.length - 1 ? " and " : ", ")}<SiteLink href={go(x)}>{text(x, "title")}</SiteLink></span>)}.</p>
      : <div className="s-roles">{roles.map((x, i) => <article key={x.key} id={x.key} className={i % 2 ? "flip" : ""}><div><h2>{text(x, "title")}</h2><p>{text(x, "text")}</p><Points items={list(x, "points")} /></div>{text(x, "image") && <Window title={text(x, "title")}><Shot src={text(x, "image")} alt={`The workspace for ${text(x, "title")} in SampBidx`} sizes="(max-width: 900px) 94vw, 620px" /></Window>}</article>)}</div>)}
  </>;
}
function Ecosystem({ items }: { items: SiteItem[] }) {
  return <ul className="s-eco">{items.map((x) => {
    const name = text(x, "title"), href = text(x, "href"), a = text(x, "app") as SampApp || sampApp(name), inner = <><span className="sign">{a && <AppMark app={a} size={64} still />}</span><b>{name}</b><span className="t">{text(x, "text")}</span></>;
    return <li key={x.key}>{href ? <a href={href} target="_blank" rel="noopener">{inner}<span className="s-go">Explore {name}<ArrowUpRight className="size-4" aria-hidden /><span className="sr-only"> (opens in a new tab)</span></span></a> : <div>{inner}</div>}</li>;
  })}</ul>;
}

// ---------- Kinds that the Console can still add ----------
function FeatureGrid({ items }: { items: SiteItem[] }) { return <div className="s-feats">{items.map((f) => <article key={f.key}><h3><Icon name={text(f, "icon")} />{text(f, "title")}</h3><p>{text(f, "text")}</p></article>)}</div>; }
function Problems({ items }: { items: SiteItem[] }) { return <div className="s-feats">{items.filter((u) => text(u, "problem")).map((u) => <article key={u.key}><h3>{text(u, "title")}</h3><p>{text(u, "problem")}</p><Points items={[text(u, "text")]} /></article>)}</div>; }
/** What each person opens, sees and decides. Clients and vendors stand apart, because they work outside the organisation. */
function Workspaces({ items }: { items: SiteItem[] }) {
  const team = items.filter((x) => x.data.type !== "outside"), outside = items.filter((x) => x.data.type === "outside");
  return <>
    <div className="s-places">{team.map((x) => <article key={x.key} id={x.key}>
      <div className="txt"><p className="who">{text(x, "who")}</p><h3>{text(x, "title")}</h3><p>{text(x, "text")}</p>
        <dl>{([["Sees", text(x, "sees")], ["Decides", text(x, "decides")]] as const).map(([k, v]) => v && <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl></div>
      {text(x, "image") && <div className={`art${text(x, "second") ? " two" : ""}`}><Window title={text(x, "title")}><Shot src={text(x, "image")} alt={`The start page of the ${text(x, "title")} in SampBidx`} sizes="(max-width: 1020px) 94vw, 760px" /></Window>
        {text(x, "second") && <Crop className="b" src={text(x, "second")} x={100} y={22} zoom={127} alt={`A working page of the ${text(x, "title")}`} sizes="(max-width: 1020px) 60vw, 480px" />}</div>}
    </article>)}</div>
    {outside.length > 0 && <div className="s-doors">{outside.map((x) => <article key={x.key} id={x.key}><p className="who">{text(x, "who")}</p><h3>{text(x, "title")}</h3><p>{text(x, "text")}</p></article>)}</div>}
  </>;
}
export function Compare({ items }: { items: SiteItem[] }) {
  return <div className="s-compare" role="table" aria-label="Before and after"><div role="row" className="h"><span role="columnheader">Your work</span><span role="columnheader">Scattered files and mailboxes</span><span role="columnheader">With SampBidx</span></div>{items.map((c) => <div role="row" key={c.key}><b role="rowheader">{text(c, "title")}</b><span role="cell"><Cross aria-hidden />{text(c, "before")}</span><span role="cell" className="new"><Check aria-hidden />{text(c, "after")}</span></div>)}</div>;
}
export function HelpShelves({ s }: { s: SiteBundle }) {
  const by = (k: string) => (s.entries.ARTICLE ?? []).filter((a) => a.data.category === k);
  return <div className="s-shelves">{(s.entries.ARTICLE_CATEGORY ?? []).filter((c) => by(c.key).length).map((c) => <article key={c.key}><h3><SiteLink href={`/knowledge-base#${c.key}`}>{text(c, "title")}</SiteLink></h3><p>{text(c, "text")}</p><ul>{by(c.key).slice(0, 5).map((a) => <li key={a.key}><SiteLink href={`/knowledge-base/${text(a, "slug")}`}>{text(a, "title")}</SiteLink></li>)}</ul></article>)}</div>;
}

/** Which data a kind of section shows. A section without anything to show leaves the page. */
export function Section({ s, e, at }: { s: SiteBundle; e: SiteItem; at: number }) {
  const all = (k: string) => s.entries[k] ?? [], home = (k: string) => all(k).filter((x) => x.data.home === true), kind = text(e, "layout"), buttons = buttonsOf(s, e), points = list<SitePoint>(e, "points");
  const box = (inner: ReactNode, cls = "") => <section className={`s-sec ${kind} ${cls}`} id={kind}><div className="s-wrap"><Head eyebrow={text(e, "eyebrow")} title={text(e, "title")} text={text(e, "text")} /><div className="s-rise">{inner}</div>{buttons.length > 0 && <Buttons items={buttons} />}</div></section>;
  switch (kind) {
    case "hero": return <Hero s={s} e={e} buttons={buttons} />;
    case "strip": return points.length ? <Strip e={e} /> : null;
    case "film": return filmOf(s).video ? <section className="s-sec film" id="film"><div className="s-wrap"><Head eyebrow={text(e, "eyebrow")} title={text(e, "title")} text={text(e, "text")} /><Film film={filmOf(s)} /><FilmFacts s={s} e={e} />{buttons.length > 0 && <Buttons items={buttons} />}</div></section> : null;
    case "usps": return all("USP").length ? box(<UspIndex items={all("USP").map((x) => toUsp(s, x))} />) : null;
    case "workspaces": return all("WORKSPACE").length ? box(<Workspaces items={all("WORKSPACE")} />, "tint") : null;
    case "showcase": return home("SCREEN").length ? box(<Gallery screens={home("SCREEN").map(toScreen)} />) : null;
    case "modules": return all("FEATURE_GROUP").some((g) => g.data.module === true) ? box(<Modules s={s} />) : null;
    case "features": return home("FEATURE").length ? box(<FeatureGrid items={home("FEATURE")} />) : null;
    case "problems": return all("USP").some((u) => text(u, "problem")) ? box(<Problems items={all("USP")} />) : null;
    case "workflow": return all("STEP").length ? box(<Workflow steps={all("STEP").map(toStep)} />, "tint") : null;
    case "solutions": return all("SOLUTION").length && s.settings.pages.solutions === true ? box(<Solutions s={s} items={all("SOLUTION")} short />) : null;
    case "compare": return all("COMPARE").length ? box(<Compare items={all("COMPARE")} />) : null;
    case "demos": return home("DEMO").length ? box(<Demos demos={home("DEMO").map(toDemo)} />, "tint") : null;
    case "family": return all("APP").length ? box(<Ecosystem items={all("APP")} />, "tint") : null;
    case "pricing": return s.settings.pages.pricing === true ? box(<PlanCards s={s} />) : null;
    case "faq": return home("FAQ").length ? <section className="s-sec faq" id="faq"><div className="s-wrap s-two"><div><Head eyebrow={text(e, "eyebrow")} title={text(e, "title")} text={text(e, "text")} /><Buttons items={buttons} /></div><FaqList items={faqItems(home("FAQ"))} /></div></section> : null;
    case "help": return all("ARTICLE").length ? box(<><HelpSearch /><HelpShelves s={s} /></>) : null;
    case "text": return <section className="s-sec" key={at}><div className="s-wrap s-two"><div><Head eyebrow={text(e, "eyebrow")} title={text(e, "title")} text={text(e, "text")} /><Buttons items={buttons} /></div><div>{text(e, "image") && <img src={text(e, "image")} alt={text(e, "title")} loading="lazy" width={560} height={450} />}{points.length > 0 && <Points items={points.map((p) => (p.text ? `${p.title}: ${p.text}` : p.title))} />}</div></div></section>;
    case "closing": return <Closing title={text(e, "title")} text={text(e, "text")} buttons={buttons} />;
    default: return null;
  }
}
export function Closing({ title, text: t, buttons }: { title: string; text: string; buttons: SiteButton[] }) {
  return <section className="s-closing"><div className="s-wrap"><h2>{title}</h2><div>{t && <p>{t}</p>}<Buttons items={buttons} big /></div></div></section>;
}
/** The end of every inner page: the closing call of the homepage, so it is written once. */
export function PageEnd({ s }: { s: SiteBundle }) {
  const e = (s.entries.SECTION ?? []).find((x) => x.data.layout === "closing"); return e ? <Section s={s} e={e} at={0} /> : null;
}
