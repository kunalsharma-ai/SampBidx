import type { Metadata } from "next";
import { Section } from "@/components/site/sections";
import { JsonLd } from "@/components/site/parts";
import { getSite, pageMeta, sitePage, siteUrl } from "@/lib/site";

export const generateMetadata = (): Promise<Metadata> => pageMeta("home");
export default async function Home() {
  if (!(await getSite())) return null; // the layout says that the website rests
  const s = await sitePage("home"), name = String(s.settings.brand.name), social = Object.values(s.settings.social).filter(Boolean);
  return <>
    <JsonLd data={{ "@context": "https://schema.org", "@graph": [
      { "@type": "SoftwareApplication", name, applicationCategory: "BusinessApplication", operatingSystem: "Web", url: siteUrl("/"), description: String(s.settings.seo.homeText) },
      { "@type": "Organization", name: String(s.settings.contact.company || name), url: siteUrl("/"), logo: siteUrl("/android-chrome-512.png"), ...(social.length ? { sameAs: social } : {}) }] }} />
    {s.entries.SECTION.map((e, i) => <Section key={e.key} s={s} e={e} at={i} />)}
  </>;
}
