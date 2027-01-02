import { PageHero, SiteLink } from "@/components/site/parts";

export default function NotFound() {
  return <PageHero tone={4} crumbs={[]} title="This page does not exist" text="It may have moved, or the address has a small mistake. The code for that is 404."><div className="s-buttons"><SiteLink href="/" className="s-btn main">Go to the homepage</SiteLink><SiteLink href="/help" className="s-btn soft">Search the Help Centre</SiteLink><SiteLink href="/contact" className="s-btn plain">Contact us</SiteLink></div></PageHero>;
}
