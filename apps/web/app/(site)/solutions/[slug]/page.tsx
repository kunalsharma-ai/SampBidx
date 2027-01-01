import type { Metadata } from "next";
import type { SiteItem } from "@sampbidx/core";
import { Detail } from "@/components/site/Detail";
import { SiteLink } from "@/components/site/parts";
import { pathOf } from "@/components/site/sections";
import { entryMeta, getEntry, goneOrMoved, list, sitePage, text } from "@/lib/site";

type P = { params: Promise<{ slug: string }> };
export async function generateMetadata({ params }: P): Promise<Metadata> { const { slug } = await params, e = await getEntry("solutions", slug); return e ? entryMeta("solutions", e, `/solutions/${slug}`) : {}; }
export default async function Page({ params }: P) {
  const { slug } = await params, s = await sitePage("solutions"), e = await getEntry("solutions", slug), path = `/solutions/${slug}`; if (!e) return goneOrMoved(path);
  const groups = s.settings.pages.features === true ? list(e, "groups").map((k) => s.entries.FEATURE_GROUP.find((g) => g.key === k)).filter((x): x is SiteItem => !!x) : [], others = s.entries.SOLUTION.filter((x) => x.key !== e.key && text(x, "type") === "industry" && pathOf("SOLUTION", x));
  return <Detail s={s} e={e} path={path} body={text(e, "body")} crumbs={[{ name: "Solutions", path: "/solutions" }, { name: text(e, "title"), path }]} image={text(e, "image")} points={list(e, "points")}
    side={others.length > 0 && <><h2>Other industries</h2><ul className="links">{others.map((x) => <li key={x.key}><SiteLink href={pathOf("SOLUTION", x)}>{text(x, "title")}</SiteLink></li>)}</ul></>}
    next={[{ title: "The parts you will use most", items: groups.map((g) => ({ name: text(g, "title"), text: text(g, "text"), path: pathOf("FEATURE_GROUP", g) || `/features#${g.key}` })) }]} />;
}
