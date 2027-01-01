"use client";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import { ArrowLeft, ArrowUpRight, BookOpen, ChevronRight, LifeBuoy, Mail, Search, X } from "lucide-react";
import type { SiteHit } from "@sampbidx/core";
import type { Captcha } from "@/components/auth/HumanCheck";
import { AppMark } from "@/components/brand/AppBrand";
import { Mark } from "@/components/brand/Logo";
import { api } from "@/lib/api";
import { EnquiryForm } from "./EnquiryForm";
import { Icon, SiteLink } from "./parts";
import { Rich } from "./Rich";

interface Question { key: string; title: string; text: string; category: string; related: string[]; articles: string[] }
interface Category { key: string; title: string; text: string; icon: string }
type View = { at: "home" } | { at: "category"; key: string } | { at: "answer"; key: string } | { at: "search"; q: string } | { at: "form"; subject?: string };

/**
 * The support chat of the public website. It answers from the questions the Console wrote and says so; nobody pretends
 * to be there. What it cannot answer goes to the support team through the form.
 */
export interface Connect { href: string; title: string; text: string }
export function Support({ help, connect, welcome, note, form, files, captcha, categories, questions, articles, centre }: { help: boolean; connect: Connect | null; welcome: string; note: string; form: boolean; files: boolean; captcha: Captcha | null; categories: Category[]; questions: Question[]; articles: { key: string; title: string; slug: string }[]; centre: boolean }) {
  const [which, setWhich] = useState<"help" | "chat" | null>(null), open = which === "help", setOpen = (x: boolean) => setWhich(x ? "help" : null), [trail, setTrail] = useState<View[]>([{ at: "home" }]), [typed, setTyped] = useState(""), [hits, setHits] = useState<SiteHit[] | null>(null), [thinking, setThinking] = useState(false);
  const view = trail[trail.length - 1], path = usePathname(), body = useRef<HTMLDivElement>(null), button = useRef<HTMLButtonElement>(null), second = useRef<HTMLButtonElement>(null), dock = useRef<HTMLDivElement>(null), panel = useRef<HTMLDivElement>(null);
  const byKey = useMemo(() => new Map(questions.map((q) => [q.key, q])), [questions]), cats = categories.filter((c) => questions.some((q) => q.category === c.key));
  const go = (v: View) => setTrail((t) => [...t, v]);
  const close = () => { const b = which === "chat" ? second : button; setWhich(null); requestAnimationFrame(() => b.current?.focus()); };
  useEffect(() => { body.current?.scrollTo(0, 0); }, [trail]);
  useEffect(() => { if (window.matchMedia("(max-width: 640px)").matches) setWhich(null); }, [path]);
  // Any link on the page can open one of the two: <a href="#support"> and <a href="#sampconnect">
  useEffect(() => { const f = (e: MouseEvent) => { const h = (e.target as Element).closest?.('a[href="#support"], a[href="#sampconnect"]')?.getAttribute("href"); if (!h) return; e.preventDefault(); setWhich(h === "#support" ? "help" : "chat"); }; document.addEventListener("click", f); return () => document.removeEventListener("click", f); }, []);
  useEffect(() => { if (!which) return; panel.current?.focus(); const k = (e: KeyboardEvent) => e.key === "Escape" && close(); addEventListener("keydown", k); return () => removeEventListener("keydown", k); }, [which]); // eslint-disable-line react-hooks/exhaustive-deps
  // The buttons step aside wherever they would cover something one has to reach: a form, the footer, the open menu.
  useEffect(() => {
    let frame = 0, was = scrollY, down = false; const e = dock.current; if (!e) return;
    const look = () => { frame = 0; if (e.dataset.open) return e.classList.remove("away"); const r = e.getBoundingClientRect(); const small = innerWidth <= 680, y = scrollY; if (Math.abs(y - was) > 6) { down = y > was && y > 240; was = y; } const hit = (small && down) || [...document.querySelectorAll(small ? "[data-dock-away], main .s-btn.main" : "[data-dock-away]")].some((x) => { if (x.contains(e)) return false; const q = x.getBoundingClientRect(); return q.width > 0 && q.left < r.right + 8 && q.right > r.left - 8 && q.top < r.bottom + 8 && q.bottom > r.top - 8; }); e.classList.toggle("away", hit); };
    const soon = () => { frame ||= requestAnimationFrame(look); }, o = new ResizeObserver(soon), m = new MutationObserver(soon);
    soon(); addEventListener("scroll", soon, { passive: true }); addEventListener("resize", soon); o.observe(document.body); const mob = document.getElementById("s-mobile"); if (mob) m.observe(mob, { attributes: true });
    return () => { cancelAnimationFrame(frame); removeEventListener("scroll", soon); removeEventListener("resize", soon); o.disconnect(); m.disconnect(); };
  }, [path, which]);
  const asked = view.at === "search" ? view.q : "";
  useEffect(() => {
    if (!asked) return; let on = true; setHits(null); setThinking(true);
    api<SiteHit[]>(`/public/site/search?q=${encodeURIComponent(asked)}`).then((h) => on && setHits(h)).catch(() => on && setHits([])).finally(() => on && setThinking(false)); return () => { on = false; };
  }, [asked]);
  const bot = (c: ReactNode) => <div className="bot"><span className="face"><Mark size={20} /></span><div className="say">{c}</div></div>, me = (t: string) => <div className="me">{t}</div>;
  const ask = (q: Question) => <button key={q.key} type="button" className="q" onClick={() => go({ at: "answer", key: q.key })}><span>{q.title}</span><ChevronRight className="size-4" aria-hidden /></button>;
  const more = <div className="miss"><b>Didn&apos;t find what you&apos;re looking for?</b>{form ? <button type="button" className="s-btn soft" onClick={() => go({ at: "form", subject: asked })}><Mail className="size-4" aria-hidden />Contact support</button> : <SiteLink href="/contact" className="s-btn soft">Contact us</SiteLink>}</div>;
  const cur = view.at === "answer" ? byKey.get(view.key) : undefined, cat = view.at === "category" ? categories.find((c) => c.key === view.key) : undefined;
  return (
    <div ref={dock} className={`s-support ${which ? "open" : ""}`} data-open={which ?? undefined}>
      {open && <div ref={panel} className="panel" role="dialog" aria-label="Help and support" tabIndex={-1}>
        <div className="hd">{trail.length > 1 ? <button type="button" aria-label="Back" onClick={() => setTrail((t) => t.slice(0, -1))}><ArrowLeft className="size-5" /></button> : <span className="ic"><LifeBuoy className="size-5" aria-hidden /></span>}
          <div><b>Help &amp; support</b><small>{note}</small></div><button type="button" aria-label="Close help and support" onClick={close}><X className="size-5" /></button></div>
        <div className="body" ref={body} aria-live="polite">
          {view.at === "home" && <>{bot(welcome)}<div className="cats">{cats.map((c, i) => <button key={c.key} type="button" style={{ animationDelay: `${i * 45}ms` }} onClick={() => go({ at: "category", key: c.key })}><span className="ic"><Icon name={c.icon} /></span><span><b>{c.title}</b><small>{c.text}</small></span></button>)}</div>{more}</>}
          {cat && <>{me(cat.title)}{bot("Which of these questions is yours?")}<div className="qs">{questions.filter((q) => q.category === cat.key).map(ask)}</div>{more}</>}
          {cur && (() => {
            const rel = cur.related.map((k) => byKey.get(k)).filter((x): x is Question => !!x), art = cur.articles.map((k) => articles.find((a) => a.key === k)).filter((x): x is NonNullable<typeof x> => !!x);
            return <>{me(cur.title)}{bot(<Rich text={cur.text} />)}{art.length > 0 && <div className="arts">{art.map((a) => <SiteLink key={a.key} href={`/knowledge-base/${a.slug}`}><BookOpen className="size-4" aria-hidden />{a.title}</SiteLink>)}</div>}{rel.length > 0 && <><h3>Related questions</h3><div className="qs">{rel.map(ask)}</div></>}{more}</>;
          })()}
          {view.at === "search" && <>{me(view.q)}{thinking ? <div className="bot"><span className="face"><Mark size={20} /></span><div className="say dots" aria-label="Searching"><i /><i /><i /></div></div> : hits?.length ? <>{bot("This is what I found in the Help Centre.")}<div className="qs">{hits.slice(0, 6).map((h) => { const q = h.type === "faq" ? byKey.get(h.key) : undefined; return q ? ask(q) : <SiteLink key={h.key} className="q" href={h.href}><span><BookOpen className="size-4" aria-hidden />{h.title}</span><ChevronRight className="size-4" aria-hidden /></SiteLink>; })}</div></> : bot(form ? "I have no answer to that. Our support team can help you by e-mail." : "I have no answer to that. Try other words or choose a topic.")}{more}</>}
          {view.at === "form" && <>{bot("Tell us what you need. A person reads your message and answers by e-mail.")}<EnquiryForm topics={["SUPPORT"]} files={files} captcha={captcha} compact subject={view.subject} /></>}
        </div>
        {view.at !== "form" && <form className="ask" onSubmit={(e) => { e.preventDefault(); const q = typed.trim(); if (q.length > 1) { go({ at: "search", q }); setTyped(""); } }}><Search className="size-4" aria-hidden /><input value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="Type a question" aria-label="Type a question" maxLength={200} /><button type="submit" disabled={typed.trim().length < 2}>Ask</button></form>}
        <div className="ft">{trail.length > 1 && <button type="button" onClick={() => setTrail([{ at: "home" }])}>All topics</button>}{centre && <SiteLink href="/help">Open the Help Centre</SiteLink>}</div>
      </div>}
      {which === "chat" && connect && <div ref={panel} className="panel chat" role="dialog" aria-label="SampConnect Chat" tabIndex={-1}>
        <div className="hd"><AppMark app="sampconnect" size={38} tile still /><div><b>SampConnect Chat</b><small>Team chat of the Samp family</small></div><button type="button" aria-label="Close SampConnect Chat" onClick={close}><X className="size-5" /></button></div>
        <div className="body"><h3>{connect.title}</h3><p>{connect.text}</p>{connect.href && <SiteLink href={connect.href} className="s-btn main">Open SampConnect<ArrowUpRight className="size-4" aria-hidden /></SiteLink>}
          {help && form && <div className="miss"><b>No SampConnect account?</b><span>Leave us a message here. A person reads it and answers by e-mail.</span><button type="button" className="s-btn soft" onClick={() => { setTrail([{ at: "home" }, { at: "form" }]); setWhich("help"); }}><Mail className="size-4" aria-hidden />Write a message</button></div>}</div>
      </div>}
      <div className="fabs">
        {connect && which !== "help" && <button ref={second} type="button" className="fab chat" aria-label="SampConnect Chat" aria-expanded={which === "chat"} aria-haspopup="dialog" onClick={() => setWhich(which === "chat" ? null : "chat")}>{which === "chat" ? <X className="size-5" aria-hidden /> : <AppMark app="sampconnect" size={26} still />}<span>{which === "chat" ? "Close" : "SampConnect Chat"}</span></button>}
        {help && which !== "chat" && <button ref={button} type="button" className="fab" aria-label={open ? "Close" : "Help & Support"} aria-expanded={open} aria-haspopup="dialog" onClick={() => setOpen(!open)}>{open ? <X className="size-5" aria-hidden /> : <LifeBuoy className="size-5" aria-hidden />}<span>{open ? "Close" : "Help & Support"}</span></button>}
      </div>
    </div>
  );
}
