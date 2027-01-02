import type { Metadata } from "next";
import type { ReactNode } from "react";
import { SITE_THEMES, entryPath, type SiteBundle } from "@sampbidx/core";
import { Logo } from "@/components/brand/Logo";
import { Banner, Header, LookPicker, type NavLink } from "@/components/site/Chrome";
import { ContactLines, SiteLink } from "@/components/site/parts";
import { CookieSettings, Measure } from "@/components/site/Measure";
import { Glide } from "@/components/site/Glide";
import { Support } from "@/components/site/Support";
import { earlyScript, isDark, siteCss } from "@/components/site/theme";
import { getSite, list, openHref, text } from "@/lib/site";
import "./site.css";

export const dynamic = "force-dynamic";
/** The marks with which Google and Bing recognise the owner of the website. Entered in the Console. */
export async function generateMetadata(): Promise<Metadata> {
  const t = (await getSite())?.settings.tracking ?? {};
  return { verification: { ...(t.google ? { google: String(t.google) } : {}), ...(t.bing ? { other: { "msvalidate.01": String(t.bing) } } : {}) } };
}
const SOCIAL = [["linkedin", "LinkedIn"], ["youtube", "YouTube"], ["facebook", "Facebook"], ["instagram", "Instagram"], ["x", "X"]] as const;

function SiteLogo({ s, dark, height = 34 }: { s: SiteBundle; dark?: boolean; height?: number }) {
  const b = s.settings.brand, own = String((dark ? b.logoDark : b.logoLight) ?? "");
  return own ? <img src={own} alt={String(b.name)} height={height} style={{ height, width: "auto", maxWidth: 200 }} /> : <Logo dark={dark} height={height} />;
}

/** Shown while the content cannot be loaded. The way into the application stays open. */
const Resting = () => <main className="s-rest"><Logo height={44} /><h1>We will be back in a moment</h1><p>The website cannot be loaded right now. You can still go to the login page.</p><a className="s-btn main" href="/login">Login</a></main>;

export default async function SiteLayout({ children }: { children: ReactNode }) {
  const s = await getSite(), look = s?.settings.look ?? { theme: "white", themes: ["white"], mode: "light", mayChoose: false };
  const shell = (inner: ReactNode) => (
    <div className={`site ${isDark(look.theme) ? "mode-dark" : "mode-light"}`} data-theme={String(look.theme)} data-motion={String(look.motion ?? "full")} data-font={String(look.font ?? "modern")} data-no-translate suppressHydrationWarning>
      <script dangerouslySetInnerHTML={{ __html: earlyScript(look) }} /><style dangerouslySetInnerHTML={{ __html: siteCss(look) }} />{inner}
    </div>
  );
  if (!s) return shell(<Resting />);
  if (!s.on && !s.preview) return shell(children);
  const links = (place: string): NavLink[] => (s.entries.LINK ?? []).filter((l) => l.data.place === place && openHref(s, text(l, "href"))).map((l) => ({ title: text(l, "title"), href: text(l, "href"), text: text(l, "text"), icon: text(l, "icon") }));
  const today = new Date().toISOString().slice(0, 10), banner = (s.entries.BANNER ?? []).find((b) => (!text(b, "from") || text(b, "from") <= today) && (!text(b, "to") || text(b, "to") >= today));
  const { buttons, contact, social, brand, support, forms, connect, tracking } = s.settings, apps = s.entries.APP ?? [], signup = openHref(s, "/signup") ? String(buttons.signup) : null;
  const choices = SITE_THEMES.filter((t) => list({ key: "", updated: "", data: look }, "themes").includes(t.key) || t.key === look.theme);
  const legal = (s.entries.PAGE ?? []).filter((p) => p.data.footer === true), counting = !!(tracking.ga || tracking.gtm);
  return shell(<>
    <Glide /><a href="#content" className="s-skip">Skip to the content</a>
    {s.preview && <div className="s-preview">Preview: drafts are shown, only to you.<a href="/api/public/site/preview">Leave the preview</a></div>}
    {banner && <Banner id={`${banner.key}:${banner.updated}`} title={text(banner, "title")} button={text(banner, "button")} href={text(banner, "href")} />}
    <Header menu={links("menu")} resources={links("resources")} login={String(buttons.login)} signup={signup} demo={forms.demo === true && openHref(s, "/book-a-demo") ? "Book a Demo" : null}
      logo={<><span className="in-light"><SiteLogo s={s} /></span><span className="in-dark"><SiteLogo s={s} dark /></span></>}
      picker={look.mayChoose === true ? <LookPicker themes={choices.map((t) => ({ ...t }))} first={String(look.theme)} /> : null} />
    <main id="content">{children}</main>
    <footer className="s-footer"><div className="s-wrap">
      <div className="top">
        <div className="about"><SiteLogo s={s} dark height={38} /><p>{String(brand.tagline)}</p><div className="s-buttons">{openHref(s, "/signup") && <SiteLink href="/signup" className="s-btn main">{String(buttons.signup)}</SiteLink>}{forms.demo === true && openHref(s, "/book-a-demo") && <SiteLink href="/book-a-demo" className="s-btn soft">Book a Demo</SiteLink>}</div><ContactLines c={contact} /></div>
        {([["Product", links("product")], ["Features", links("features")], ["Industries", links("industries")], ["Help & Support", links("support")], ["Company", links("company")]] as const).map(([t, l]) => l.length > 0 && <nav key={t} aria-label={t}><h2>{t}</h2>{l.map((x) => <SiteLink key={x.title} href={x.href}>{x.title}</SiteLink>)}{t === "Help & Support" && support.chat === true && <a href="#support">Ask a question</a>}{t === "Help & Support" && connect.on === true && <a href="#sampconnect">SampConnect Chat</a>}</nav>)}
      </div>
      {apps.length > 0 && <nav className="family" aria-label="Other Samp applications">{apps.filter((a) => text(a, "app") !== "sampbidx").map((a) => (text(a, "href") ? <a key={a.key} href={text(a, "href")} target="_blank" rel="noopener"><img src={`/apps/${text(a, "app")}/icon.png`} alt="" width={22} height={22} loading="lazy" />{text(a, "title")}</a> : <span key={a.key}><img src={`/apps/${text(a, "app")}/icon.png`} alt="" width={22} height={22} loading="lazy" />{text(a, "title")}</span>))}</nav>}
      <div className="low"><span>© {new Date().getFullYear()} {String(contact.company || brand.name)}</span><span className="legal">{legal.map((p) => <SiteLink key={p.key} href={entryPath("PAGE", text(p, "slug"))}>{text(p, "title")}</SiteLink>)}{counting && <CookieSettings />}</span>
        <span className="social">{SOCIAL.filter(([k]) => social[k]).map(([k, n]) => <a key={k} href={String(social[k])} target="_blank" rel="noopener noreferrer">{n}</a>)}</span></div>
    </div></footer>
    <Measure ga={String(tracking.ga ?? "")} gtm={String(tracking.gtm ?? "")} notice={String(tracking.notice ?? "")} />
    {(support.chat === true || connect.on === true) && <Support help={support.chat === true} connect={connect.on === true ? { href: String(connect.href ?? ""), title: String(connect.title), text: String(connect.text) } : null} welcome={String(support.welcome)} note={String(support.note)} form={forms.support === true} files={forms.files === true} captcha={s.captcha}
      categories={(s.entries.FAQ_CATEGORY ?? []).map((c) => ({ key: c.key, title: text(c, "title"), text: text(c, "text"), icon: text(c, "icon") }))}
      questions={(s.entries.FAQ ?? []).map((q) => ({ key: q.key, title: text(q, "title"), text: text(q, "text"), category: text(q, "category"), related: list(q, "related"), articles: list(q, "articles") }))}
      articles={s.settings.pages.knowledge === true ? (s.entries.ARTICLE ?? []).map((a) => ({ key: a.key, title: text(a, "title"), slug: text(a, "slug") })) : []} centre={s.settings.pages.help === true} />}
  </>);
}
