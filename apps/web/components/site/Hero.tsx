import type { SiteButton, SiteItem } from "@sampbidx/core";
import { BadgeCheck, Clock3, Send } from "lucide-react";
import { list, text } from "@/lib/site";
import { Backdrop, Buttons, Shot, Window } from "./parts";
import { Tilt } from "./interactive";

const WEEK = [38, 52, 45, 66, 58, 81, 94];
/** The opening: the promise on one side, the application itself in a lit room on the other. The small cards show example data. */
export function Hero({ e, buttons, screen }: { e: SiteItem; buttons: SiteButton[]; screen: { image: string; dark: string; title: string } | null }) {
  const own = text(e, "image"), title = text(e, "title").split(/(?<=[.!?])\s+/);
  return (
    <section className="s-hero"><Backdrop />
      <div className="s-wrap">
        <div className="copy">
          {text(e, "eyebrow") && <span className="s-eyebrow">{text(e, "eyebrow")}</span>}
          <h1>{title.map((l, i) => <span key={l} style={{ animationDelay: `${i * 110}ms` }} className={i === title.length - 1 && title.length > 1 ? "hot" : ""}>{l} </span>)}</h1>
          <p>{text(e, "text")}</p><Buttons items={buttons} big />
          {list<{ title: string }>(e, "points").length > 0 && <ul className="facts">{list<{ title: string }>(e, "points").map((p) => <li key={p.title}>{p.title}</li>)}</ul>}
        </div>
        <Tilt className="stage">
          <div className="floor" aria-hidden />
          {screen && <div className="screen"><Window title={screen.title}><Shot src={screen.image} dark={screen.dark} alt={`${screen.title} of SampBidx, with an invented company`} eager sizes="(max-width: 1100px) 92vw, 760px" /></Window></div>}
          <img className="island" src={own || "/site/hero.webp"} alt="" width={1200} height={975} fetchPriority="high" />
          <div className="float a" aria-hidden><span className="ic"><BadgeCheck className="size-5" /></span><span><b>Quotation approved</b><small>Ready to send</small></span></div>
          <div className="float b" aria-hidden><small>Bids submitted</small><div className="bars">{WEEK.map((h, i) => <i key={i} style={{ height: `${h}%`, animationDelay: `${500 + i * 70}ms` }} />)}</div></div>
          <div className="float c" aria-hidden><span className="ic"><Clock3 className="size-5" /></span><span><b>Due in 4 hours</b><span className="meter"><i /></span></span></div>
        </Tilt>
      </div>
    </section>
  );
}

const WAY = ["Request", "Specification", "Price", "Approval", "Sent", "Won"];
/** Short facts, and a bid that travels through its stages. */
export function Strip({ e }: { e: SiteItem }) {
  return (
    <section className="s-strip" aria-label={text(e, "title")}><div className="s-wrap">
      <div className="way" aria-hidden><span className="track"><i /></span>{WAY.map((w, i) => <span key={w} className="st" style={{ animationDelay: `${i * 1.6}s` }}><b />{w}</span>)}<span className="go"><Send className="size-4" /></span></div>
      <dl>{list<{ title: string; text: string }>(e, "points").map((p) => <div key={p.title}><dt>{p.title}</dt><dd>{p.text}</dd></div>)}</dl>
    </div></section>
  );
}
