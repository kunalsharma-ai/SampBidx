import type { Metadata } from "next";
import { DemoForm } from "@/components/site/DemoForm";
import { ContactLines, PageHero, SiteLink } from "@/components/site/parts";
import { goneOrMoved, openHref, pageMeta, sitePage } from "@/lib/site";

export const generateMetadata = (): Promise<Metadata> => pageMeta("demo");
export default async function Page() {
  const s = await sitePage("demo"); if (s.settings.forms.demo !== true) return goneOrMoved("/book-a-demo");
  return <>
    <PageHero tone={3} crumbs={[{ name: "Book a demo", path: "/book-a-demo" }]} title="Book a free demo" text="Bring a request like the ones you receive every week. We follow it through SampBidx together, from the first e-mail to the finished quotation." />
    <section className="s-sec first"><div className="s-wrap s-contact"><DemoForm captcha={s.captcha} />
      <aside><div><h2>What happens next</h2><ol className="s-next"><li><b>We confirm the time</b>A person from our team writes to you by e-mail, or suggests another time.</li><li><b>We look at your way of working</b>Tell us who prepares, approves and sends your quotations today.</li><li><b>You see it on real screens</b>No slides. Ask whatever you like on the way.</li></ol></div>
        {openHref(s, "/signup") && <div><h2>Rather try it yourself?</h2><p>Create a free account and prepare your first quotation today.</p><SiteLink href="/signup" className="s-btn soft">{String(s.settings.buttons.signup)}</SiteLink></div>}
        <ContactLines c={s.settings.contact} title="Reach us" /></aside></div></section>
  </>;
}
