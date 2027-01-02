import type { Metadata } from "next";
import { PageHero } from "@/components/site/parts";
import { Rich } from "@/components/site/Rich";
import { PageEnd } from "@/components/site/sections";
import { pageMeta, sitePage, text } from "@/lib/site";

export const generateMetadata = (): Promise<Metadata> => pageMeta("updates");
export default async function Page() {
  const s = await sitePage("updates"), l = [...s.entries.UPDATE].sort((a, b) => text(b, "date").localeCompare(text(a, "date")));
  return <>
    <PageHero tone={4} crumbs={[{ name: "Product updates", path: "/updates" }]} title="What is new in SampBidx" text="New and better things, newest first." />
    <section className="s-sec first"><div className="s-wrap">{l.length ? <ol className="s-updates">{l.map((u) => <li key={u.key} id={u.key}><div><time dateTime={text(u, "date")}>{new Date(text(u, "date")).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" })}</time>{text(u, "tag") && <span className="tag">{text(u, "tag")}</span>}</div><div><h2>{text(u, "title")}</h2><Rich text={text(u, "text")} />{text(u, "image") && <img src={text(u, "image")} alt="" loading="lazy" />}</div></li>)}</ol> : <p>There are no updates yet.</p>}</div></section>
    <PageEnd s={s} />
  </>;
}
