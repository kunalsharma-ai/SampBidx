import Link from "next/link";
import { Fragment, type CSSProperties, type ReactNode } from "react";
import { ArrowRight, Check } from "lucide-react";
import type { SiteBundle, SiteButton, SiteItem } from "@sampbidx/core";
import { Board, type Tone } from "./Board";
import { ICONS } from "@/lib/icons";
import { siteUrl } from "@/lib/url";

/** Links inside the website change the page without a reload. Login, sign-up and other addresses load fully. */
export function SiteLink({ href, children, className, ...rest }: { href: string; children: ReactNode; className?: string } & Record<string, unknown>) {
  if (/^https?:/i.test(href)) return <a href={href} className={className} target="_blank" rel="noopener noreferrer" {...rest}>{children}</a>;
  if (!href.startsWith("/")) return <a href={href} className={className} {...rest}>{children}</a>;
  return <Link href={href} className={className} prefetch={/^\/(login|signup)/.test(href) ? false : undefined} {...rest}>{children}</Link>;
}
export function Icon({ name, className = "size-5" }: { name: string; className?: string }) { const I = ICONS[name] ?? ICONS["check-circle"]; return <I className={className} aria-hidden />; }

export function Buttons({ items, big, center }: { items: SiteButton[]; big?: boolean; center?: boolean }) {
  if (!items.length) return null;
  return <div className={`s-buttons ${center ? "center" : ""}`}>{items.map((b) => <SiteLink key={b.label + b.href} href={b.href} className={`s-btn ${b.look} ${big ? "big" : ""}`}>{b.label}{b.look === "main" && <ArrowRight className="size-4" aria-hidden />}</SiteLink>)}</div>;
}
/** The words of a headline rise one after the other when it comes into view. */
export const Words = ({ text }: { text: string }) => <>{text.split(" ").map((w, i) => <Fragment key={i}>{i > 0 && " "}<span className="w"><span style={{ "--i": Math.min(i, 9) } as CSSProperties}>{w}</span></span></Fragment>)}</>;
export function Head({ eyebrow, title, text, center, as: H = "h2", children }: { eyebrow?: string; title: string; text?: string; center?: boolean; as?: "h1" | "h2"; children?: ReactNode }) {
  return <div className={`s-head ${center ? "center" : ""}`}>{eyebrow && <span className="s-eyebrow">{eyebrow}</span>}<H><Words text={title} /></H>{text && <p>{text}</p>}{children}</div>;
}
export function Points({ items, className }: { items: string[]; className?: string }) {
  return items.length ? <ul className={`s-points ${className ?? ""}`}>{items.map((p) => <li key={p}><Check aria-hidden /><span>{p}</span></li>)}</ul> : null;
}
/** Screens that also exist as a picture of the application on a phone. Phones get that one, so everything can be read. */
const ON_PHONE = new Set("super-home manager-home exec-home bid-dashboard analytics bid-detail bid-pricing quotations quotation-compare approvals new-bid follow-ups leaderboard clients client-360 vendor-dashboard won-lost".split(" "));
const ownShot = (u: string) => /^\/site\/screens\/([\w-]+)\.webp$/.exec(u)?.[1];
export const phoneShot = (u: string) => { const k = ownShot(u)?.replace(/-dark$/, ""); return k && ON_PHONE.has(k) ? `/site/screens/${k}-m.webp` : ""; };
/** A screen of the application. The ones that ship with SampBidx also exist in a small size. */
export function Shot({ src, dark, alt, eager, sizes = "(max-width: 900px) 94vw, 900px", phone }: { src: string; dark?: string; alt: string; eager?: boolean; sizes?: string; /** Show the phone version on phones */ phone?: boolean }) {
  const one = (u: string, cls: string, label: string) => {
    const own = ownShot(u), small = phone ? phoneShot(u) : "", img = <img key={cls} src={u} srcSet={own ? `${u.replace(".webp", "-s.webp")} 900w, ${u} 2000w` : undefined} sizes={own ? sizes : undefined} alt={label} width={2000} height={1250} loading={eager ? "eager" : "lazy"} fetchPriority={eager && !cls.includes("dark") ? "high" : undefined} decoding="async" draggable={false} className={cls} />;
    return small ? <picture key={cls}><source media="(max-width: 680px)" srcSet={small} width={640} height={1313} />{img}</picture> : img;
  };
  return dark ? <>{one(src, "in-light", alt)}{one(dark, "in-dark", alt)}</> : one(src, "", alt);
}
/**
 * A screen in a device, always whole: a laptop, a flat screen or a phone. Nothing is ever laid over it and nothing is cut.
 * On a phone it becomes a phone by itself when the screen exists in that size. `opens` lifts the lid while one scrolls to it.
 */
export function Device({ src, dark, alt, kind = "laptop", eager, sizes, opens, children, className }: { src: string; dark?: string; alt: string; kind?: "laptop" | "screen" | "phone"; eager?: boolean; sizes?: string; opens?: boolean; children?: ReactNode; className?: string }) {
  const small = phoneShot(src), only = kind === "phone";
  return <div className={`dv ${kind}${small && kind === "laptop" ? " turns" : ""}${opens ? " opens" : ""} ${className ?? ""}`}>
    <div className="lid"><div className="scr">{children ?? (only ? <img src={small || src} alt={alt} width={640} height={1313} loading="lazy" decoding="async" draggable={false} /> : <Shot src={src} dark={dark} alt={alt} eager={eager} sizes={sizes} phone={kind === "laptop"} />)}</div></div>
    {kind === "laptop" && <div className="base" aria-hidden />}
  </div>;
}
export interface Crumb { name: string; path: string }
/** The way from the homepage to this page, for readers and for search engines. */
export function Crumbs({ items }: { items: Crumb[] }) {
  const all = [{ name: "Home", path: "/" }, ...items];
  return <>
    <JsonLd data={{ "@context": "https://schema.org", "@type": "BreadcrumbList", itemListElement: all.map((c, i) => ({ "@type": "ListItem", position: i + 1, name: c.name, item: siteUrl(c.path) })) }} />
    <nav className="crumbs" aria-label="You are here">{all.map((c, i) => (i < all.length - 1 ? <span key={c.path}><SiteLink href={c.path}>{c.name}</SiteLink><i aria-hidden>/</i></span> : <span key={c.path} aria-current="page">{c.name}</span>))}</nav>
  </>;
}
/** The opening of every inner page: a room in full colour, with the wall of tiles behind the text. */
export function PageHero({ title, text, crumbs, children, aside, tone = 1 }: { title: string; text: string; crumbs: Crumb[]; children?: ReactNode; aside?: ReactNode; tone?: Tone }) {
  return <section className={`room r${tone} first s-pagehero${aside ? " with" : ""}`}><Board tone={tone} edge="bottom" /><div className="s-wrap">{crumbs.length > 0 && <Crumbs items={crumbs} />}<div className="cols"><div className="txt"><h1>{title}</h1><p>{text}</p>{children}</div>{aside}</div></div></section>;
}
export const byKey = (l: SiteItem[]) => new Map(l.map((x) => [x.key, x]));
export const openFor = (s: SiteBundle, k: string) => s.settings.pages[k] === true;
export const JsonLd = ({ data }: { data: object }) => <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(data).replace(/</g, "\\u003c") }} />;
/** The contact lines the Console filled in. Empty ones are left out. */
export function ContactLines({ c, title }: { c: Record<string, unknown>; title?: string }) {
  const v = Object.fromEntries(Object.entries(c).map(([k, x]) => [k, typeof x === "string" ? x : ""]));
  if (!Object.values(v).some(Boolean)) return null;
  return <div className="reach"><h2>{title ?? "Contact"}</h2>{v.company && <b>{v.company}</b>}{v.address && <span className="whitespace-pre-line">{v.address}</span>}{v.email && <a href={`mailto:${v.email}`}>{v.email}</a>}{v.phone && <a href={`tel:${v.phone.replace(/[^+\d]/g, "")}`}>{v.phone}</a>}{v.hours && <span>{v.hours}</span>}</div>;
}
