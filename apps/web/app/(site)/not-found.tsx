import { SiteLink } from "@/components/site/parts";

export default function NotFound() {
  return <div className="s-wrap s-lost"><img src="/art/prop-empty.webp" alt="" width={220} height={220} /><h1>This page does not exist</h1><p>It may have moved, or the address has a small mistake.</p><div className="s-buttons center"><SiteLink href="/" className="s-btn main">Go to the homepage</SiteLink><SiteLink href="/help" className="s-btn soft">Search the Help Centre</SiteLink></div></div>;
}
