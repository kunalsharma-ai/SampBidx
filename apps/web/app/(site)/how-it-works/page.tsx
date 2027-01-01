import type { Metadata } from "next";
import { Icon, JsonLd, PageHero, Points, Shot, Window } from "@/components/site/parts";
import { Workflow } from "@/components/site/interactive";
import { PageEnd, toStep } from "@/components/site/sections";
import { list, pageMeta, sitePage, text } from "@/lib/site";

export const generateMetadata = (): Promise<Metadata> => pageMeta("how");
export default async function Page() {
  const s = await sitePage("how"), steps = s.entries.STEP;
  return <>
    <JsonLd data={{ "@context": "https://schema.org", "@type": "HowTo", name: "How a bid moves through SampBidx", step: steps.map((x, i) => ({ "@type": "HowToStep", position: i + 1, name: text(x, "title"), text: text(x, "text") })) }} />
    <PageHero crumbs={[{ name: "How it works", path: "/how-it-works" }]} title="The bid management process, step by step" text="Choose a step to see who does what, and which screen they see while they do it." />
    <section className="s-sec tint workflow"><div className="s-wrap"><h2 className="sr-only">The steps at a glance</h2><Workflow steps={steps.map(toStep)} /></div></section>
    <section className="s-sec"><div className="s-wrap"><ol className="s-steps">{steps.map((x, i) => <li key={x.key} className="s-rise"><span className="n" aria-hidden>{i + 1}</span><div><h2><Icon name={text(x, "icon")} />{text(x, "title")}</h2><p>{text(x, "text")}</p><Points items={list(x, "points")} />{text(x, "who") && <p className="who">{text(x, "who")}</p>}</div>{text(x, "image") && <Window title={text(x, "title")}><Shot src={text(x, "image")} alt={`${text(x, "title")}: the screen in SampBidx`} sizes="(max-width: 900px) 94vw, 520px" /></Window>}</li>)}</ol></div></section>
    <PageEnd s={s} />
  </>;
}
