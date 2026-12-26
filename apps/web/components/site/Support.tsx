"use client";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import { ArrowLeft, BookOpen, ChevronRight, LifeBuoy, Mail, MessageCircleQuestion, Search, X } from "lucide-react";
import type { SiteHit } from "@sampbidx/core";
import type { Captcha } from "@/components/auth/HumanCheck";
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
export function Support({ welcome, note, form, files, captcha, categories, questions, articles, help }: { welcome: string; note: string; form: boolean; files: boolean; captcha: Captcha | null; categories: Category[]; questions: Question[]; articles: { key: string; title: string; slug: string }[]; help: boolean }) {
  const [open, setOpen] = useState(false), [trail, setTrail] = useState<View[]>([{ at: "home" }]), [typed, setTyped] = useState(""), [hits, setHits] = useState<SiteHit[] | null>(null), [thinking, setThinking] = useState(false);
  const view = trail[trail.length - 1], path = usePathname(), body = useRef<HTMLDivElement>(null), button = useRef<HTMLButtonElement>(null), panel = useRef<HTMLDivElement>(null);
  const byKey = useMemo(() => new Map(questions.map((q) => [q.key, q])), [questions]), cats = categories.filter((c) => questions.some((q) => q.category === c.key));
  const go = (v: View) => setTrail((t) => [...t, v]);
  const close = () => { setOpen(false); button.current?.focus(); };
  useEffect(() => { body.current?.scrollTo(0, 0); }, [trail]);
  useEffect(() => { if (window.matchMedia("(max-width: 640px)").matches) setOpen(false); }, [path]);
  // Any link on the page can open the chat: <a href="#support">
  useEffect(() => { const f = (e: MouseEvent) => { if ((e.target as Element).closest?.('a[href="#support"]')) { e.preventDefault(); setOpen(true); } }; document.addEventListener("click", f); return () => document.removeEventListener("click", f); }, []);
  useEffect(() => { if (!open) return; panel.current?.focus(); const k = (e: KeyboardEvent) => e.key === "Escape" && close(); addEventListener("keydown", k); return () => removeEventListener("keydown", k); }, [open]);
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
    <div className={`s-support ${open ? "open" : ""}`}>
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
        <div className="ft">{trail.length > 1 && <button type="button" onClick={() => setTrail([{ at: "home" }])}>All topics</button>}{help && <SiteLink href="/help">Open the Help Centre</SiteLink>}</div>
      </div>}
      <button ref={button} type="button" className="fab" aria-expanded={open} aria-haspopup="dialog" onClick={() => setOpen(!open)}>{open ? <X className="size-6" aria-hidden /> : <MessageCircleQuestion className="size-6" aria-hidden />}<span>{open ? "Close" : "Help & Support"}</span></button>
    </div>
  );
}
