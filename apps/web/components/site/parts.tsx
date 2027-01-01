import Link from "next/link";
import type { CSSProperties, ReactNode } from "react";
import { ArrowRight, Check } from "lucide-react";
import type { SiteBundle, SiteButton, SiteItem } from "@sampbidx/core";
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
export function Head({ eyebrow, title, text, center, as: H = "h2", children }: { eyebrow?: string; title: string; text?: string; center?: boolean; as?: "h1" | "h2"; children?: ReactNode }) {
  return <div className={`s-head ${center ? "center" : ""}`}>{eyebrow && <span className="s-eyebrow">{eyebrow}</span>}<H>{title}</H>{text && <p>{text}</p>}{children}</div>;
}
export function Points({ items, className }: { items: string[]; className?: string }) {
  return items.length ? <ul className={`s-points ${className ?? ""}`}>{items.map((p) => <li key={p}><Check aria-hidden /><span>{p}</span></li>)}</ul> : null;
}
/** A screen of the application. The ones that ship with SampBidx also exist in a small size for phones. */
export function Shot({ src, dark, alt, eager, sizes = "(max-width: 900px) 94vw, 900px" }: { src: string; dark?: string; alt: string; eager?: boolean; sizes?: string }) {
  const one = (u: string, cls: string, label: string) => { const own = /^\/site\/screens\/([\w-]+)\.webp$/.test(u); return <img key={cls} src={u} srcSet={own ? `${u.replace(".webp", "-s.webp")} 900w, ${u} 2000w` : undefined} sizes={own ? sizes : undefined} alt={label} width={2000} height={1250} loading={eager ? "eager" : "lazy"} fetchPriority={eager && !cls.includes("dark") ? "high" : undefined} decoding="async" draggable={false} className={cls} />; };
  return dark ? <>{one(src, "in-light", alt)}{one(dark, "in-dark", alt)}</> : one(src, "", alt);
}
/** A quiet window around a screen, so it reads as the application and not as a part of this page. */
export function Window({ children, title, className }: { children: ReactNode; title?: string; className?: string }) {
  return <div className={`s-window ${className ?? ""}`}><div className="bar" aria-hidden><i /><i /><i /><span>{title ?? "SampBidx"}</span><b /></div><div className="view">{children}</div></div>;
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
export function PageHero({ title, text, crumbs, children, aside }: { title: string; text: string; crumbs: Crumb[]; children?: ReactNode; aside?: ReactNode }) {
  return <section className="s-pagehero"><div className="s-wrap"><Crumbs items={crumbs} /><div className="cols"><h1>{title}</h1><div><p>{text}</p>{children}</div></div>{aside}</div></section>;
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

/** A part of a screen, enlarged, so that one can read it. `x` and `y` say in percent where to look. */
export function Crop({ src, dark, alt, x = 50, y = 50, zoom = 100, className, sizes }: { src: string; dark?: string; alt: string; x?: number; y?: number; zoom?: number; className?: string; sizes?: string }) {
  return <div className={`s-crop ${className ?? ""}`} style={{ "--x": `${x}%`, "--y": `${y}%`, "--z": zoom / 100 } as CSSProperties}><div><Shot src={src} dark={dark} alt={alt} sizes={sizes ?? "(max-width: 900px) 130vw, 1000px"} /></div></div>;
}
