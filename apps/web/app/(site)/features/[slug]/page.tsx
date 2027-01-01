import type { Metadata } from "next";
import type { SiteItem } from "@sampbidx/core";
import { Detail, FeatList } from "@/components/site/Detail";
import { Head } from "@/components/site/parts";
import { pathOf } from "@/components/site/sections";
import { entryMeta, getEntry, goneOrMoved, list, sitePage, text } from "@/lib/site";

type P = { params: Promise<{ slug: string }> };
export async function generateMetadata({ params }: P): Promise<Metadata> { const { slug } = await params, e = await getEntry("features", slug); return e ? entryMeta("features", e, `/features/${slug}`) : {}; }
export default async function Page({ params }: P) {
  const { slug } = await params, s = await sitePage("features"), e = await getEntry("features", slug), path = `/features/${slug}`; if (!e) return goneOrMoved(path);
  const screen = s.entries.SCREEN.find((x) => x.key === e.data.screen), items = s.entries.FEATURE.filter((f) => f.data.group === e.key), name = text(e, "title");
  const to = (kind: "FEATURE_GROUP" | "SOLUTION") => (x: SiteItem) => ({ name: text(x, "title"), text: text(x, "text"), path: pathOf(kind, x) || (kind === "SOLUTION" ? `/solutions#${x.key}` : `/features#${x.key}`) });
  return <Detail s={s} e={e} path={path} body={text(e, "body")} crumbs={[{ name: "Features", path: "/features" }, { name, path }]} image={text(screen, "image")} dark={text(screen, "dark")} points={items.slice(0, 7).map((f) => text(f, "title"))}
    more={items.length > 0 ? <section className="s-sec tint"><div className="s-wrap"><Head title={`What ${name.toLowerCase()} includes`} text="Only functions that are live today are listed." /><FeatList items={items} /></div></section> : undefined}
    next={[{ title: "Where it helps most", items: s.settings.pages.solutions === true ? list(e, "related").map((k) => s.entries.SOLUTION.find((x) => x.key === k)).filter((x): x is SiteItem => !!x).map(to("SOLUTION")) : [] }]} />;
}
