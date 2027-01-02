import type { ReactNode } from "react";
import { ArrowRight, ArrowUpRight, X as Cross, Check } from "lucide-react";
import { SITE_ENTRY_PAGES, entryPath, type SiteBundle, type SiteButton, type SiteFrame, type SiteItem, type SitePoint } from "@sampbidx/core";
import { AppMark } from "@/components/brand/AppBrand";
import { sampApp, type SampApp } from "@/lib/apps";
import { list, openHref, text } from "@/lib/site";
import { siteUrl } from "@/lib/url";
import { Film, type FilmData } from "./Film";
import { Demos, FaqList, HelpSearch, Workflow, type Demo, type Step } from "./interactive";
import { Board, type Tone } from "./Board";
import { Buttons, Device, Head, Icon, JsonLd, Points, SiteLink, Words } from "./parts";
import { PlanCards } from "./Pricing";
import { Rich } from "./Rich";
import { Flap, Gallery, Hero as Stage, Pair, UspWall, type Screen, type Usp } from "./showcase";

export const toScreen = (x: SiteItem): Screen => ({ key: x.key, title: text(x, "title"), text: text(x, "text"), points: list(x, "points"), who: text(x, "who"), image: text(x, "image"), dark: text(x, "dark"), tone: text(x, "tone") });
export const toStep = (x: SiteItem): Step => ({ key: x.key, title: text(x, "title"), text: text(x, "text"), points: list(x, "points"), icon: text(x, "icon"), who: text(x, "who"), image: text(x, "image") });
export const toDemo = (x: SiteItem): Demo => ({ key: x.key, title: text(x, "title"), text: text(x, "text"), video: text(x, "video"), image: text(x, "image") || list<SiteFrame>(x, "frames")[0]?.image || "", frames: list<SiteFrame>(x, "frames") });
const toUsp = (s: SiteBundle, x: SiteItem): Usp => ({ key: x.key, title: text(x, "title"), text: text(x, "text"), problem: text(x, "problem"), points: list(x, "points"), icon: text(x, "icon"), image: text(x, "image"), href: openHref(s, text(x, "href")) ? text(x, "href") : "" });
export const buttonsOf = (s: SiteBundle, e: SiteItem) => list<SiteButton>(e, "buttons").filter((b) => openHref(s, b.href));
export const faqItems = (l: SiteItem[]) => l.map((q) => ({ key: q.key, title: text(q, "title"), body: <Rich text={text(q, "text")} /> }));
/** Where an entry opens, or nothing when it has no page of its own. */
export const pathOf = (kind: keyof typeof SITE_ENTRY_PAGES & string, e: SiteItem) => entryPath(kind, text(e, "slug"));

// ---------- Opening ----------
const PARTS = [["screen-bid-dashboard", "Bids"], ["screen-vendor-dashboard", "Vendors"], ["screen-exec-home", "My day"], ["screen-leaderboard", "Team"]] as const;
function Hero({ s, e, buttons }: { s: SiteBundle; e: SiteItem; buttons: SiteButton[] }) {
  const all = s.entries.SCREEN ?? [], four = PARTS.flatMap(([k, name]) => { const x = all.find((y) => y.key === k); return x ? [{ ...toScreen(x), dark: "", name }] : []; }), lines = text(e, "title").split(/(?<=[.!?])\s+/), own = text(e, "image");
  const first = four.length ? four : all.slice(0, 1).map((x) => ({ ...toScreen(x), name: text(x, "title") })), screens = own ? [{ key: "own", title: "Workspace", text: "", points: [], who: "", tone: "", image: own, dark: "", name: "Workspace" }] : first;
  return (
    <Stage screens={screens}>
      {text(e, "eyebrow") && <p className="s-eyebrow">{text(e, "eyebrow")}</p>}
      <h1>{lines.map((l) => <span key={l} className="line"><Words text={l} /> </span>)}</h1>
      <p className="lead">{text(e, "text")}</p><Buttons items={buttons.filter((b) => b.look !== "plain")} big /><Buttons items={buttons.filter((b) => b.look === "plain")} />
    </Stage>
  );
}
/** "247 services" becomes a large number and a name. A fact without a number stands as it is. */
const Strip = ({ e }: { e: SiteItem }) => <section className="s-facts" aria-label={text(e, "title")}><dl className="s-wrap">{list<SitePoint>(e, "points").map((p, i) => { const m = /^(\d{1,4}|One)\s+(.+)$/.exec(p.title), n = m ? Number(m[1]) || 1 : 0; return <div key={p.title} className={`c${(i % 4) + 1}`}><dt>{m ? <><Flap n={n} /><span className="sr-only">{m[1]} </span><span>{m[2]}</span></> : p.title}</dt><dd>{p.text}</dd></div>; })}</dl></section>;

// ---------- Film ----------
export const filmOf = (s: SiteBundle): FilmData => { const f = s.settings.film ?? {}, t = (k: string) => String(f[k] ?? ""); return { video: t("video"), small: t("small"), image: t("image"), name: t("name"), length: Number(f.length) || 0, story: t("story") }; };
/** The film for search engines. Only a film that stands on this website can be described as a file. */
function FilmFacts({ s, e }: { s: SiteBundle; e: SiteItem }) {
  const f = filmOf(s), abs = (u: string) => (u.startsWith("/") ? siteUrl(u) : u);
  return <JsonLd data={{ "@context": "https://schema.org", "@type": "VideoObject", name: f.name, description: f.story || text(e, "text") || f.name, thumbnailUrl: [abs(f.image || "/site/share.png")], uploadDate: e.updated, ...(f.length ? { duration: `PT${Math.floor(f.length)}S` } : {}), ...(/\.(mp4|webm)(\?|$)/i.test(f.video) ? { contentUrl: abs(f.video) } : { embedUrl: abs(f.video) }) }} />;
}

// ---------- Modules ----------
/** Every module is a card in a colour of its own, with the whole screen in it. */
function Modules({ s }: { s: SiteBundle }) {
  const groups = (s.entries.FEATURE_GROUP ?? []).filter((g) => g.data.module === true);
  return <div className="s-modules">{groups.map((g, i) => {
    const x = (s.entries.SCREEN ?? []).find((y) => y.key === text(g, "screen")), feats = (s.entries.FEATURE ?? []).filter((f) => f.data.group === g.key).slice(0, 4), to = openHref(s, "/features") ? pathOf("FEATURE_GROUP", g) || `/features#${g.key}` : "", name = text(g, "title");
    return <article key={g.key} className={`mod p${(i % 6) + 1}`}>
      <div className="txt"><h3><span className="ic"><Icon name={text(g, "icon")} className="size-6" /></span>{name}</h3><p>{text(g, "text")}</p><ul>{feats.map((f) => <li key={f.key}>{text(f, "title")}</li>)}</ul>{to && <SiteLink href={to} className="s-go">Explore {name}<ArrowRight className="size-4" aria-hidden /></SiteLink>}</div>
      {x && <Device kind="screen" src={text(x, "image")} dark={text(x, "dark")} alt={`${text(x, "title")} in SampBidx`} sizes="(max-width: 900px) 84vw, 560px" className="s-rise" />}
    </article>;
  })}</div>;
}

// ---------- Industries, ecosystem ----------
export function Solutions({ s, items, short }: { s: SiteBundle; items: SiteItem[]; short?: boolean }) {
  const ind = items.filter((x) => text(x, "type") === "industry"), roles = items.filter((x) => text(x, "type") !== "industry"), go = (x: SiteItem) => pathOf("SOLUTION", x) || `/solutions#${x.key}`;
  return <>
    <div className="s-slats">{ind.map((x, i) => <SiteLink key={x.key} href={go(x)} className={`c${(i % 4) + 1}`}><Icon name={text(x, "icon")} className="size-8" /><b>{text(x, "title")}</b><span><span>{text(x, "text")}</span><ArrowRight className="size-5" aria-hidden /></span></SiteLink>)}</div>
    {roles.length > 0 && (short ? <p className="s-also">And for the people behind the bids: {roles.map((x, i) => <span key={x.key}>{i > 0 && (i === roles.length - 1 ? " and " : ", ")}<SiteLink href={go(x)}>{text(x, "title")}</SiteLink></span>)}.</p>
      : <div className="s-roles">{roles.map((x, i) => <article key={x.key} id={x.key} className={i % 2 ? "flip" : ""}><div><h2>{text(x, "title")}</h2><p>{text(x, "text")}</p><Points items={list(x, "points")} /></div>{text(x, "image") && <Device src={text(x, "image")} alt={`The start page of ${text(x, "title")} in SampBidx`} sizes="(max-width: 900px) 84vw, 620px" opens />}</article>)}</div>)}
  </>;
}
/** Requests come in from SampForce and won bids go on to SampTrek. The line shows just that; all applications stand below it. */
function Ecosystem({ items }: { items: SiteItem[] }) {
  const has = (k: string) => items.some((x) => text(x, "app") === k), way = (["sampforce", "sampbidx", "samptrek"] as const).filter(has);
  return <>
    {way.length === 3 && <div className="s-way" role="img" aria-label="A request goes from SampForce to SampBidx, and a won bid goes on to SampTrek">{way.map((a, i) => <span key={a} className="at"><span className={`sign ${a}`}><AppMark app={a} size={a === "sampbidx" ? 84 : 64} still /></span>{i < 2 && <span className="path"><em>{i ? "Won bid" : "Request"}</em><i /></span>}</span>)}</div>}
    <ul className="s-eco">{items.map((x) => {
    const name = text(x, "title"), href = text(x, "href"), a = text(x, "app") as SampApp || sampApp(name), inner = <><span className="sign">{a && <AppMark app={a} size={64} still />}</span><b>{name}</b><span className="t">{text(x, "text")}</span></>;
    return <li key={x.key}>{href ? <a href={href} target="_blank" rel="noopener">{inner}<span className="s-go">Explore {name}<ArrowUpRight className="size-4" aria-hidden /><span className="sr-only"> (opens in a new tab)</span></span></a> : <div>{inner}</div>}</li>;
  })}</ul></>;
}

// ---------- Kinds that the Console can still add ----------
function FeatureGrid({ items }: { items: SiteItem[] }) { return <div className="s-feats">{items.map((f) => <article key={f.key}><h3><Icon name={text(f, "icon")} />{text(f, "title")}</h3><p>{text(f, "text")}</p></article>)}</div>; }
function Problems({ items }: { items: SiteItem[] }) { return <div className="s-feats">{items.filter((u) => text(u, "problem")).map((u) => <article key={u.key}><h3>{text(u, "title")}</h3><p>{text(u, "problem")}</p><Points items={[text(u, "text")]} /></article>)}</div>; }
/** What each person opens, sees and decides: one room in full colour per workspace. Clients and vendors stand apart, because they work outside the organisation. */
function Workspaces({ items, e, buttons }: { items: SiteItem[]; e: SiteItem; buttons: SiteButton[] }) {
  const team = items.filter((x) => x.data.type !== "outside"), outside = items.filter((x) => x.data.type === "outside"), tone = (i: number) => ((i % 4) + 1) as Tone;
  return <div id="workspaces" className="s-places">
    <section className="s-sec"><div className="s-wrap"><Head eyebrow={text(e, "eyebrow")} title={text(e, "title")} text={text(e, "text")} /></div></section>
    {team.map((x, i) => <article key={x.key} id={x.key} className={`room r${tone(i)}${i ? ` u${tone(i - 1)}` : ""}${i === team.length - 1 ? " last" : ""}`}><Board tone={tone(i)} under={i ? tone(i - 1) : undefined} edge={i === team.length - 1 ? "both" : "top"} /><div className="s-wrap">
      <div className="txt"><p className="who">{text(x, "who")}</p><h3>{text(x, "title")}</h3><p>{text(x, "text")}</p>
        <dl>{([["Sees", text(x, "sees")], ["Decides", text(x, "decides")]] as const).map(([k, v]) => v && <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl></div>
      {text(x, "image") && <Pair one={text(x, "image")} two={text(x, "second")} oneName="Start page" twoName={text(x, "secondName") || "Second screen"} title={text(x, "title")} />}
    </div></article>)}
    <section className="s-sec"><div className="s-wrap">{outside.length > 0 && <div className="s-doors">{outside.map((x, i) => <article key={x.key} id={x.key} className={`p${i + 4}`}><p className="who">{text(x, "who")}</p><h3>{text(x, "title")}</h3><p>{text(x, "text")}</p></article>)}</div>}<Buttons items={buttons} /></div></section>
  </div>;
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
  const box = (inner: ReactNode, cls = "") => <section className={`s-sec ${kind} ${cls}`} id={kind}><div className="s-wrap"><Head eyebrow={text(e, "eyebrow")} title={text(e, "title")} text={text(e, "text")} />{inner}{buttons.length > 0 && <Buttons items={buttons} />}</div></section>;
  switch (kind) {
    case "hero": return <Hero s={s} e={e} buttons={buttons} />;
    case "strip": return points.length ? <Strip e={e} /> : null;
    case "film": return filmOf(s).video ? <section className="room rnight s-sec film" id="film"><Board tone="night" edge="both" /><div className="s-wrap"><Head eyebrow={text(e, "eyebrow")} title={text(e, "title")} text={text(e, "text")} /><Film film={filmOf(s)} /><FilmFacts s={s} e={e} />{buttons.length > 0 && <Buttons items={buttons} />}</div></section> : null;
    case "usps": return all("USP").length ? box(<UspWall items={all("USP").map((x) => toUsp(s, x))} />) : null;
    case "workspaces": return all("WORKSPACE").length ? <Workspaces items={all("WORKSPACE")} e={e} buttons={buttons} /> : null;
    case "showcase": return home("SCREEN").length ? box(<Gallery screens={home("SCREEN").map(toScreen)} />, "tint") : null;
    case "modules": return all("FEATURE_GROUP").some((g) => g.data.module === true) ? box(<Modules s={s} />) : null;
    case "features": return home("FEATURE").length ? box(<FeatureGrid items={home("FEATURE")} />) : null;
    case "problems": return all("USP").some((u) => text(u, "problem")) ? box(<Problems items={all("USP")} />) : null;
    case "workflow": return all("STEP").length ? box(<Workflow steps={all("STEP").map(toStep)} />, "tint") : null;
    case "solutions": return all("SOLUTION").length && s.settings.pages.solutions === true ? box(<Solutions s={s} items={all("SOLUTION")} short />) : null;
    case "compare": return all("COMPARE").length ? box(<Compare items={all("COMPARE")} />) : null;
    case "demos": return home("DEMO").length ? box(<Demos demos={home("DEMO").map(toDemo)} />, "tint") : null;
    case "family": return all("APP").length ? box(<Ecosystem items={all("APP")} />, "tint") : null;
    case "pricing": return s.settings.pages.pricing === true ? box(<PlanCards s={s} />) : null;
    case "faq": return home("FAQ").length ? <section className="s-sec faq tint" id="faq"><div className="s-wrap s-two"><div><Head eyebrow={text(e, "eyebrow")} title={text(e, "title")} text={text(e, "text")} /><Buttons items={buttons} /></div><FaqList items={faqItems(home("FAQ"))} /></div></section> : null;
    case "help": return all("ARTICLE").length ? box(<><HelpSearch /><HelpShelves s={s} /></>) : null;
    case "text": return <section className="s-sec" key={at}><div className="s-wrap s-two"><div><Head eyebrow={text(e, "eyebrow")} title={text(e, "title")} text={text(e, "text")} /><Buttons items={buttons} /></div><div>{text(e, "image") && <img src={text(e, "image")} alt={text(e, "title")} loading="lazy" width={560} height={450} />}{points.length > 0 && <Points items={points.map((p) => (p.text ? `${p.title}: ${p.text}` : p.title))} />}</div></div></section>;
    case "closing": return <Closing title={text(e, "title")} text={text(e, "text")} buttons={buttons} />;
    default: return null;
  }
}
export function Closing({ title, text: t, buttons }: { title: string; text: string; buttons: SiteButton[] }) {
  return <section className="room r1 s-closing"><Board tone={1} /><div className="s-wrap"><h2><Words text={title} /></h2><div>{t && <p>{t}</p>}<Buttons items={buttons} big /></div></div></section>;
}
/** The end of every inner page: the closing call of the homepage, so it is written once. */
export function PageEnd({ s }: { s: SiteBundle }) {
  const e = (s.entries.SECTION ?? []).find((x) => x.data.layout === "closing"); return e ? <Section s={s} e={e} at={0} /> : null;
}
