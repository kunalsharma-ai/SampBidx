"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { motion } from "motion/react";
import { ArrowRight, CircleHelp, Eye, History, Inbox, Lightbulb, MessageCircleHeart, Send } from "lucide-react";
import { useMe, useApi } from "@/lib/hooks";
import { APP } from "@/lib/routing";
import { timeAgo } from "@/lib/format";
import { Button, Skeleton, Textarea } from "@/components/ui";
import { CategoryMark, FeedbackSign, StatusPill, TAB_EVENT, openFeedback, setTabHidden, tabHidden, useSetup, type Setup } from "./shared";
import type { MineData } from "./Mine";

const rise = (i: number) => ({ initial: { opacity: 0, y: 18 }, animate: { opacity: 1, y: 0 }, transition: { type: "spring" as const, stiffness: 240, damping: 26, delay: 0.04 * i } });

/** The start page of the Feedback Centre. */
export function FeedbackLanding() {
  const { data: s, error } = useSetup(); const { data: mine } = useApi<MineData>("/feedback?filter=all"); const { data: me } = useMe(); const [off, setOff] = useState(false); useEffect(() => { const f = () => setOff(tabHidden()); f(); window.addEventListener(TAB_EVENT, f); return () => window.removeEventListener(TAB_EVENT, f); }, []);
  if (error) return <p role="alert" className="card p-6 text-(--bad)">{(error as Error).message}</p>; if (!s) return <div className="space-y-4"><Skeleton className="h-80" /><Skeleton className="h-40" /></div>;
  const ask = s.categories.find((c) => c.kind === "question"), idea = s.categories.find((c) => c.kind === "feature") ?? s.categories.find((c) => c.kind === "improvement"); const shortcut = me?.access.feedback_shortcut?.state === "active";
  return (
    <div className="fb space-y-8">
      <section className="fb-hero">
        <div aria-hidden className="fb-hero-back"><i /><i /><i /></div>
        <div className="relative z-[1] min-w-0"><motion.div {...rise(0)} className="flex items-center gap-3"><span className="fb-hero-sign"><FeedbackSign size={64} /></span><span className="text-sm font-bold uppercase tracking-[0.18em] opacity-95">Feedback &amp; Suggestions</span></motion.div>
          <motion.h1 {...rise(1)} className="mt-5 max-w-2xl text-3xl font-extrabold leading-[1.08] tracking-tight text-balance sm:text-4xl xl:text-5xl">{s.texts.headline}</motion.h1><motion.p {...rise(2)} className="mt-4 max-w-xl text-base leading-relaxed opacity-95 sm:text-lg">{s.texts.message}</motion.p>
          <motion.div {...rise(3)} className="mt-7 flex flex-wrap gap-3"><button type="button" disabled={!s.may.send} onClick={() => openFeedback()} className="fb-cta"><MessageCircleHeart aria-hidden className="size-5" />Share Your Feedback<ArrowRight aria-hidden className="size-5 rtl:rotate-180" /></button><Link href={`${APP}/feedback/mine`} className="fb-cta-2"><History aria-hidden className="size-5" />My Feedback{!!mine?.counts.all && <b className="rounded-full bg-white/25 px-2 text-sm tabular-nums">{mine.counts.all}</b>}</Link></motion.div>
        </div>
        <Scene />
      </section>

      {!!mine?.counts.waiting && <Link href={`${APP}/feedback/mine?filter=waiting`} className="fb-wait"><Inbox aria-hidden className="size-5 shrink-0" /><span className="min-w-0 flex-1"><b>The team has a question for you.</b> <span>Your answer helps to go on.</span></span><ArrowRight aria-hidden className="size-5 shrink-0 rtl:rotate-180" /></Link>}

      {s.quick.length > 0 && <section aria-labelledby="fb-quick"><h2 id="fb-quick" className="text-xl font-extrabold tracking-tight">How is it going right now?</h2><div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-5">{s.quick.map((q, i) => <motion.button key={q.key} type="button" {...rise(i)} disabled={!s.may.send} onClick={() => openFeedback({ category: q.category })} className="fb-quick" style={{ "--tone": s.categories.find((c) => c.key === q.category)?.tone } as React.CSSProperties}><span aria-hidden className="fb-quick-face">{q.emoji}</span><span className="min-w-0 flex-1 text-start font-bold leading-snug">{q.text}</span></motion.button>)}</div></section>}

      <section aria-labelledby="fb-cats"><h2 id="fb-cats" className="text-xl font-extrabold tracking-tight">Choose what you want to share</h2>
        <div className="mt-4 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">{s.categories.map((c, i) => <motion.button key={c.key} type="button" {...rise(i)} disabled={!s.may.send} onClick={() => openFeedback({ category: c.key })} className="fb-card" style={{ "--tone": c.tone } as React.CSSProperties}><CategoryMark c={c} size={52} /><span className="min-w-0 flex-1 text-start"><span className="block text-base font-extrabold leading-snug">{c.name}</span><span className="mt-1 block text-sm leading-relaxed muted">{c.text}</span></span><ArrowRight aria-hidden className="fb-go size-5 shrink-0 rtl:rotate-180" /></motion.button>)}</div>
      </section>

      {(idea || ask) && <section className="grid gap-5 lg:grid-cols-2">
        {idea && <Quick s={s} category={idea.key} icon={<Lightbulb aria-hidden className="size-6" />} tone={idea.tone} title="Suggestion Box" text="Drop an idea for a new feature or a better way of working. One sentence is enough to begin." label="Your idea" hint="It would be great if..." button="Add to the box" />}
        {ask && <Quick s={s} category={ask.key} icon={<CircleHelp aria-hidden className="size-6" />} tone={ask.tone} title="Ask Anything" text="Ask about SampBidx, a feature or how something works. A person from the team answers, not an automatic reply." label="Your question" hint="How can I..." button="Ask the question" />}
      </section>}

      {!!mine?.rows.length && <section aria-labelledby="fb-last"><div className="flex items-end justify-between gap-3"><h2 id="fb-last" className="text-xl font-extrabold tracking-tight">Your latest feedback</h2><Link href={`${APP}/feedback/mine`} className="text-sm font-bold text-(--accent) hover:underline">Show all</Link></div>
        <ul className="mt-4 grid gap-3 md:grid-cols-2 xl:grid-cols-3">{mine.rows.slice(0, 3).map((f) => <li key={f.id}><Link href={`${APP}/feedback/${f.id}`} className="fb-row h-full"><CategoryMark c={s.categories.find((c) => c.key === f.category)} size={38} /><span className="min-w-0 flex-1"><span className="block truncate font-bold" data-no-translate>{f.title}</span><span className="mt-1.5 flex flex-wrap items-center gap-2 text-xs muted"><StatusPill list={s.statuses} value={f.status} /><span data-no-translate>{f.ref}</span><span>{timeAgo(f.updatedAt)}</span></span></span></Link></li>)}</ul></section>}

      <footer className="fb-end"><p className="text-lg font-extrabold text-balance sm:text-xl">{s.texts.motto}</p><p className="mt-1 text-sm font-semibold muted">{s.texts.objective}</p>{shortcut && off && <Button variant="outline" size="sm" className="mt-4" icon={<Eye className="size-3.5" />} onClick={() => setTabHidden(false)}>Show the feedback button on every page</Button>}</footer>
    </div>
  );
}

/** One field that opens the full form with what was typed. Nothing is sent from here. */
function Quick({ s, category, icon, tone, title, text, label, hint, button }: { s: Setup; category: string; icon: React.ReactNode; tone: string; title: string; text: string; label: string; hint: string; button: string }) {
  const [v, setV] = useState("");
  return <form className="fb-box" style={{ "--tone": tone } as React.CSSProperties} onSubmit={(e) => { e.preventDefault(); openFeedback({ category, description: v.trim() || undefined }); setV(""); }}><div className="flex items-start gap-3.5"><span className="fb-mark size-12">{icon}</span><div className="min-w-0"><h2 className="text-lg font-extrabold">{title}</h2><p className="mt-0.5 text-sm muted">{text}</p></div></div><Textarea aria-label={label} placeholder={hint} rows={3} maxLength={2000} className="mt-4 min-h-24" value={v} disabled={!s.may.send} onChange={(e) => setV(e.target.value)} /><div className="mt-3 flex justify-end"><Button type="submit" disabled={!s.may.send || !v.trim()} icon={<Send className="size-4 rtl:-scale-x-100" />}>{button}</Button></div></form>;
}

/** Notes that travel to one open hand-drawn box: an idea, a question, a problem and a thank-you. */
function Scene() {
  return (
    <svg viewBox="0 0 420 340" aria-hidden className="fb-scene">
      <defs><linearGradient id="fbg1" x1="0" y1="0" x2="1" y2="1"><stop stopColor="#fff" /><stop offset="1" stopColor="#e9e2ff" /></linearGradient><linearGradient id="fbg2" x1="0" y1="0" x2="0" y2="1"><stop stopColor="#fde68a" /><stop offset="1" stopColor="#fb923c" /></linearGradient><linearGradient id="fbg3" x1="0" y1="0" x2="1" y2="1"><stop stopColor="#312e81" /><stop offset="1" stopColor="#1e1b4b" /></linearGradient></defs>
      <ellipse cx="212" cy="318" rx="150" ry="13" fill="#0b0730" opacity=".35" />
      <g><path d="M92 214h240l-20 92a14 14 0 0 1-14 11H126a14 14 0 0 1-14-11Z" fill="url(#fbg3)" /><path d="M78 196h268a10 10 0 0 1 10 10v14a10 10 0 0 1-10 10H78a10 10 0 0 1-10-10v-14a10 10 0 0 1 10-10Z" fill="#4338ca" /><rect x="140" y="207" width="144" height="11" rx="5.500" fill="#0f0a3c" /><path className="fb-heart" d="M212 294s-26-14-26-31c0-8 6-13 13-13 6 0 10 3 13 8 3-5 7-8 13-8 7 0 13 5 13 13 0 17-26 31-26 31Z" fill="#f472b6" /></g>
      <g className="fb-fly f1"><rect x="150" y="120" width="124" height="66" rx="12" fill="url(#fbg1)" /><rect x="166" y="138" width="66" height="8" rx="4" fill="#8b5cf6" /><rect x="166" y="154" width="92" height="7" rx="3.500" fill="#c4b5fd" /></g>
      <g className="fb-fly f2"><path d="M34 60h92a14 14 0 0 1 14 14v42a14 14 0 0 1-14 14H74l-20 18v-18H34a14 14 0 0 1-14-14V74a14 14 0 0 1 14-14Z" fill="#22d3ee" /><text x="80" y="108" textAnchor="middle" fontSize="38" fontWeight="800" fill="#083344">?</text></g>
      <g className="fb-fly f3"><circle cx="216" cy="54" r="30" fill="url(#fbg2)" /><path d="M205 82h22v7a6 6 0 0 1-6 6h-10a6 6 0 0 1-6-6Z" fill="#fff" /><path d="M207 52l9 9 9-9M216 61v19" stroke="#9a3412" strokeWidth="3.500" fill="none" strokeLinecap="round" /><g stroke="#fde68a" strokeWidth="4" strokeLinecap="round"><path d="M216 8v8M176 24l6 6M256 24l-6 6M168 56h8M256 56h8" /></g></g>
      <g className="fb-fly f4"><path d="M298 74h84a14 14 0 0 1 14 14v40a14 14 0 0 1-14 14h-20v18l-20-18h-44a14 14 0 0 1-14-14V88a14 14 0 0 1 14-14Z" fill="#fff" /><g fill="#f59e0b">{[312, 332, 352].map((x) => <path key={x} transform={`translate(${x} 98) scale(.8)`} d="m10 0 3 7 7 .7-5.300 4.800L16.200 20 10 16l-6.200 4 1.500-7.500L0 7.700 7 7Z" />)}</g></g>
    </svg>
  );
}
