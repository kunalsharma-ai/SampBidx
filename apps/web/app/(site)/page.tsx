import type { Metadata } from "next";
import { Section } from "@/components/site/sections";
import { JsonLd } from "@/components/site/parts";
import { getSite, pageMeta, sitePage, siteUrl, text } from "@/lib/site";

export const generateMetadata = (): Promise<Metadata> => pageMeta("home");
export default async function Home() {
  if (!(await getSite())) return null; // the layout says that the website rests
  const s = await sitePage("home"), name = String(s.settings.brand.name), c = s.settings.contact, social = Object.values(s.settings.social).filter(Boolean), org = { "@id": siteUrl("/#organization") };
  const offers = s.plans.filter((p) => p.price !== null && !p.priceText).map((p) => ({ "@type": "Offer", name: p.name, price: Number(((p.price ?? 0) * (1 - p.discount / 100)).toFixed(2)), priceCurrency: p.currency, url: siteUrl("/pricing") }));
  return <>
    <JsonLd data={{ "@context": "https://schema.org", "@graph": [
      { "@type": "Organization", ...org, name: String(c.company || name), url: siteUrl("/"), logo: siteUrl("/android-chrome-512.png"), ...(social.length ? { sameAs: social } : {}),
        contactPoint: { "@type": "ContactPoint", contactType: "customer support", url: siteUrl("/contact"), ...(c.email ? { email: c.email } : {}), ...(c.phone ? { telephone: c.phone } : {}), availableLanguage: "English" } },
      { "@type": "WebSite", "@id": siteUrl("/#website"), name, url: siteUrl("/"), publisher: org, inLanguage: "en" },
      { "@type": "WebPage", "@id": siteUrl("/#webpage"), url: siteUrl("/"), name: String(s.settings.seo.homeTitle), description: String(s.settings.seo.homeText), isPartOf: { "@id": siteUrl("/#website") }, about: { "@id": siteUrl("/#software") } },
      { "@type": "SoftwareApplication", "@id": siteUrl("/#software"), name, applicationCategory: "BusinessApplication", operatingSystem: "Web", url: siteUrl("/"), description: String(s.settings.seo.homeText), publisher: org, screenshot: s.entries.SCREEN.slice(0, 3).map((x) => siteUrl(text(x, "image"))), featureList: s.entries.FEATURE_GROUP.map((g) => text(g, "title")), ...(offers.length ? { offers } : {}) }] }} />
    {s.entries.SECTION.map((e, i) => <Section key={e.key} s={s} e={e} at={i} />)}
  </>;
}
