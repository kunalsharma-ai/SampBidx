import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { EnquiryForm, type Topic } from "@/components/site/EnquiryForm";
import { ContactLines, PageHero, SiteLink } from "@/components/site/parts";
import { openHref, pageMeta, sitePage, text } from "@/lib/site";

export const generateMetadata = (): Promise<Metadata> => pageMeta("contact");
export default async function Page({ searchParams }: { searchParams: Promise<{ topic?: string }> }) {
  const { topic } = await searchParams; if (topic === "demo") redirect("/book-a-demo");
  const s = await sitePage("contact"), { forms, contact } = s.settings, first = String(topic ?? "").toUpperCase() as Topic, topics = (["SUPPORT", "SALES"] as const).filter((t) => forms[t.toLowerCase()] === true);
  const quick = s.entries.FAQ.filter((q) => q.data.home === true).slice(0, 5);
  return <>
    <PageHero tone={2} crumbs={[{ name: "Contact", path: "/contact" }]} title="Tell us what you need" text="Questions about SampBidx, technical support, or a plan that fits. A person reads every message." />
    <section className="s-sec first"><div className="s-wrap s-contact"><div className="box">{topics.length ? <EnquiryForm key={first} topics={[...topics]} first={first} files={forms.files === true} company={forms.company === true} phone={forms.phone === true} captcha={s.captcha} /> : <p>The contact form is closed at the moment.</p>}</div>
      <aside><ContactLines c={contact} title="Reach us" />
        {quick.length > 0 && openHref(s, "/faq") && <div><h2>Answered at once</h2>{quick.map((q) => <SiteLink key={q.key} href={`/faq#${q.key}`}>{text(q, "title")}</SiteLink>)}</div>}
        <div><h2>Already using SampBidx?</h2><p>Log in and use the support chat of your workspace. Your message then arrives with your organisation.</p><SiteLink href="/login" className="s-btn soft">{String(s.settings.buttons.login)}</SiteLink></div>
        {forms.demo === true && openHref(s, "/book-a-demo") && <div><h2>Would you like to see it?</h2><p>Choose a day and a time, and bring one of your own requests.</p><SiteLink href="/book-a-demo" className="s-btn soft">Book a free demo</SiteLink></div>}</aside></div></section>
  </>;
}
