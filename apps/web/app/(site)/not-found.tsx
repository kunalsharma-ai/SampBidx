import { SiteLink } from "@/components/site/parts";

export default function NotFound() {
  return <div className="s-wrap s-lost"><p className="code" aria-hidden>404</p><h1>This page does not exist</h1><p>It may have moved, or the address has a small mistake.</p><div className="s-buttons center"><SiteLink href="/" className="s-btn main">Go to the homepage</SiteLink><SiteLink href="/help" className="s-btn soft">Search the Help Centre</SiteLink><SiteLink href="/contact" className="s-btn plain">Contact us</SiteLink></div></div>;
}
