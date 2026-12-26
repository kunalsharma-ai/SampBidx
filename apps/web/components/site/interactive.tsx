"use client";
import { useEffect, useRef, useState, type CSSProperties, type PointerEvent, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { BookOpen, ChevronLeft, ChevronRight, MessageCircleQuestion, Pause, Play, Search, ThumbsDown, ThumbsUp } from "lucide-react";
import type { SiteFrame, SiteHit } from "@sampbidx/core";
import { api, post } from "@/lib/api";
import { Icon, Points, Shot, SiteLink, Window } from "./parts";

const still = () => typeof window === "undefined" || window.matchMedia("(prefers-reduced-motion: reduce)").matches || document.querySelector(".site")?.getAttribute("data-motion") === "off";
/** True while the element is on the screen, so nothing moves or loads where nobody looks. */
function useSeen<T extends Element>() {
  const ref = useRef<T>(null), [seen, setSeen] = useState(false);
  useEffect(() => { const o = new IntersectionObserver(([e]) => setSeen(e.isIntersecting), { threshold: 0.35 }); if (ref.current) o.observe(ref.current); return () => o.disconnect(); }, []);
  return [ref, seen] as const;
}

/** Leans its content a little towards the pointer. */
export function Tilt({ children, className }: { children: ReactNode; className?: string }) {
  const ref = useRef<HTMLDivElement>(null), frame = useRef(0);
  const move = (e: PointerEvent) => { if (e.pointerType !== "mouse" || still()) return; const { clientX: x, clientY: y } = e; cancelAnimationFrame(frame.current); frame.current = requestAnimationFrame(() => { const r = ref.current?.getBoundingClientRect(); if (!r) return; ref.current!.style.setProperty("--mx", String(((x - r.left) / r.width - 0.5).toFixed(3))); ref.current!.style.setProperty("--my", String(((y - r.top) / r.height - 0.5).toFixed(3))); }); };
  return <div ref={ref} className={className} onPointerMove={move} onPointerLeave={() => { ref.current?.style.setProperty("--mx", "0"); ref.current?.style.setProperty("--my", "0"); }}>{children}</div>;
}

/** Arrow keys move through a list of tabs, as people who use a keyboard expect. */
const tabKeys = (n: number, i: number, go: (i: number) => void) => (e: React.KeyboardEvent<HTMLElement>) => { const d = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key]; if (!d) return; e.preventDefault(); const x = (i + d + n) % n; go(x); (e.currentTarget.querySelectorAll('[role="tab"]')[x] as HTMLElement | undefined)?.focus(); };

export interface Screen { key: string; title: string; text: string; points: string[]; who: string; image: string; dark: string }
export function Showcase({ screens }: { screens: Screen[] }) {
  const [i, setI] = useState(0), s = screens[Math.min(i, screens.length - 1)], strip = useRef<HTMLDivElement>(null);
  useEffect(() => { const h = () => { const n = screens.findIndex((x) => `#${x.key}` === location.hash); if (n >= 0) { setI(n); strip.current?.scrollIntoView({ block: "center" }); } }; h(); addEventListener("hashchange", h); return () => removeEventListener("hashchange", h); }, [screens]);
  if (!s) return null;
  const pick = (n: number) => { setI(n); const t = strip.current, b = t?.children[n] as HTMLElement | undefined; if (t && b) t.scrollTo({ left: b.offsetLeft - t.clientWidth / 2 + b.clientWidth / 2, behavior: still() ? "auto" : "smooth" }); };
  return (
    <div className="s-show">
      <div ref={strip} className="tabs" role="tablist" aria-label="Screens of SampBidx" onKeyDown={tabKeys(screens.length, i, pick)}>{screens.map((x, n) => <button key={x.key} id={`t-${x.key}`} type="button" role="tab" aria-selected={n === i} aria-controls="s-screen" tabIndex={n === i ? 0 : -1} onClick={() => pick(n)}>{x.title}</button>)}</div>
      <div id="s-screen" role="tabpanel" aria-labelledby={`t-${s.key}`} className="stage">
        <div className="pic" key={s.key}><Window title={s.title}><Shot src={s.image} dark={s.dark} alt={`${s.title} in SampBidx, with an invented company`} /></Window></div>
        <div className="info" key={`${s.key}-i`}><h3>{s.title}</h3><p>{s.text}</p><Points items={s.points} />{s.who && <p className="who">Used by: {s.who}</p>}
          <div className="nav"><button type="button" className="s-round" aria-label="Previous screen" onClick={() => pick((i - 1 + screens.length) % screens.length)}><ChevronLeft className="size-5" /></button><span>{i + 1} / {screens.length}</span><button type="button" className="s-round" aria-label="Next screen" onClick={() => pick((i + 1) % screens.length)}><ChevronRight className="size-5" /></button></div></div>
      </div>
    </div>
  );
}

export interface Step { key: string; title: string; text: string; points: string[]; icon: string; who: string; image: string }
/** The way of a bid. Moves on by itself until somebody points at a step or chooses one. */
export function Workflow({ steps }: { steps: Step[] }) {
  const [i, setI] = useState(0), [mine, setMine] = useState(false), [ref, seen] = useSeen<HTMLDivElement>(), s = steps[Math.min(i, steps.length - 1)];
  useEffect(() => { if (mine || !seen || still()) return; const t = setInterval(() => setI((x) => (x + 1) % steps.length), 3800); return () => clearInterval(t); }, [mine, seen, steps.length]);
  if (!s) return null;
  const pick = (n: number) => { setMine(true); setI(n); };
  return (
    <div className="s-flow" ref={ref}>
      <div className="rail" role="tablist" aria-label="Steps of a bid" style={{ "--n": steps.length, "--at": i } as CSSProperties} onKeyDown={tabKeys(steps.length, i, pick)}>
        <span className="line" aria-hidden><i /></span>
        {steps.map((x, n) => <button key={x.key} id={`f-${x.key}`} type="button" role="tab" aria-selected={n === i} aria-controls="s-step" tabIndex={n === i ? 0 : -1} className={n < i ? "past" : ""} onClick={() => pick(n)} onPointerEnter={(e) => e.pointerType === "mouse" && pick(n)}><span className="dot"><Icon name={x.icon} /></span><span className="nm"><small>{n + 1}</small>{x.title}</span></button>)}
      </div>
      <div id="s-step" role="tabpanel" aria-labelledby={`f-${s.key}`} className="card">
        <div className="txt" key={s.key}><span className="no">Step {i + 1} of {steps.length}</span><h3>{s.title}</h3><p>{s.text}</p><Points items={s.points} />{s.who && <p className="who">{s.who}</p>}</div>
        <div className="pic" key={`${s.key}-p`}>{s.image && <Window title={s.title}><Shot src={s.image} alt={`${s.title}: the screen in SampBidx`} sizes="(max-width: 900px) 94vw, 620px" /></Window>}</div>
      </div>
    </div>
  );
}

export interface Demo { key: string; title: string; text: string; video: string; image: string; frames: SiteFrame[] }
const HOLD = 5200;
/** YouTube and Vimeo are loaded only after somebody pressed play, in their form without cookies. */
function videoOf(u: string): { frame?: string; file?: string; page?: string } {
  const y = /(?:youtube(?:-nocookie)?\.com\/(?:watch\?(?:.*&)?v=|embed\/|shorts\/)|youtu\.be\/)([\w-]{6,20})/.exec(u), v = /vimeo\.com\/(?:video\/)?(\d+)/.exec(u);
  return y ? { frame: `https://www.youtube-nocookie.com/embed/${y[1]}?autoplay=1&rel=0` } : v ? { frame: `https://player.vimeo.com/video/${v[1]}?autoplay=1&dnt=1` } : /\.(mp4|webm)(\?|$)/i.test(u) ? { file: u } : { page: u };
}
function Player({ d }: { d: Demo }) {
  const [i, setI] = useState(0), [run, setRun] = useState(false), [live, setLive] = useState(false), [ref, seen] = useSeen<HTMLDivElement>(), n = d.frames.length, f = d.frames[Math.min(i, n - 1)], video = d.video ? videoOf(d.video) : null;
  useEffect(() => { if (!run || !seen) return; const t = setTimeout(() => (i + 1 < n ? setI(i + 1) : setRun(false)), HOLD); return () => clearTimeout(t); }, [run, seen, i, n]);
  if (video && !video.page) return <div className="s-player" ref={ref}><div className="scr">{live ? (video.frame ? <iframe src={video.frame} title={d.title} allow="autoplay; fullscreen; picture-in-picture" allowFullScreen /> : <video src={video.file} controls autoPlay playsInline poster={d.image || undefined} />) : <button type="button" className="cover" onClick={() => setLive(true)} aria-label={`Play the video ${d.title}`}>{d.image && <Shot src={d.image} alt="" />}<span className="big"><Play className="size-8" /></span></button>}</div></div>;
  if (!f) return <div className="s-player"><div className="scr">{d.image && <Shot src={d.image} alt={d.title} />}{video?.page && <SiteLink className="big" href={video.page} aria-label={`Open the video ${d.title}`}><Play className="size-8" /></SiteLink>}</div></div>;
  const go = (x: number) => { setI(Math.max(0, Math.min(n - 1, x))); }, zoom = f.x !== null && f.y !== null;
  return (
    <div className="s-player" ref={ref} role="group" aria-label={`Guided demo: ${d.title}`}>
      <div className="scr" onClick={() => { if (!run && i === n - 1) setI(0); setRun(!run); }}>
        <div className="pic" key={i} style={{ "--x": `${f.x ?? 50}%`, "--y": `${f.y ?? 50}%`, "--z": zoom ? 1.45 : 1.04 } as CSSProperties}><Shot src={f.image} alt={f.title} /></div>
        {zoom && <span className="spot" key={`s${i}`} aria-hidden />}
        {!run && <span className="big" aria-hidden><Play className="size-8" /></span>}
      </div>
      <div className="cap" aria-live="polite"><b>{f.title}</b><span>{f.text}</span></div>
      <div className="ctl"><button type="button" onClick={() => { if (!run && i === n - 1) setI(0); setRun(!run); }} aria-label={run ? "Pause the demo" : "Play the demo"}>{run ? <Pause className="size-5" /> : <Play className="size-5" />}</button><button type="button" aria-label="Previous picture" disabled={i === 0} onClick={() => { setRun(false); go(i - 1); }}><ChevronLeft className="size-5" /></button>
        <div className="bars">{d.frames.map((x, k) => <button key={k} type="button" aria-label={`${k + 1}: ${x.title}`} aria-current={k === i} className={k < i ? "past" : k === i ? (run && seen ? "now run" : "now") : ""} onClick={() => { setRun(false); go(k); }}><i style={{ animationDuration: `${HOLD}ms` }} /></button>)}</div>
        <button type="button" aria-label="Next picture" disabled={i === n - 1} onClick={() => { setRun(false); go(i + 1); }}><ChevronRight className="size-5" /></button></div>
    </div>
  );
}
export function Demos({ demos }: { demos: Demo[] }) {
  const [i, setI] = useState(0), d = demos[Math.min(i, demos.length - 1)]; if (!d) return null;
  return (
    <div className="s-demos"><div className="main"><Player key={d.key} d={d} /></div>
      <div className="list">{demos.map((x, n) => <button key={x.key} type="button" aria-pressed={n === i} onClick={() => setI(n)}><span className="th">{x.image && <Shot src={x.image} alt="" sizes="160px" />}<Play className="size-4" aria-hidden /></span><span><b>{x.title}</b><small>{x.text}</small><em>{x.video ? "Video" : `Guided demo, ${x.frames.length} screens`}</em></span></button>)}</div></div>
  );
}

export function FaqList({ items, open }: { items: { key: string; title: string; body: ReactNode }[]; open?: boolean }) {
  useEffect(() => { const f = () => { const e = document.getElementById(location.hash.slice(1)); if (e instanceof HTMLDetailsElement) { e.open = true; e.scrollIntoView({ block: "center" }); } }; f(); addEventListener("hashchange", f); return () => removeEventListener("hashchange", f); }, []);
  return <div className="s-faq">{items.map((q, i) => <details key={q.key} id={q.key} open={open && i === 0}><summary>{q.title}<ChevronRight className="size-5" aria-hidden /></summary>{q.body}</details>)}</div>;
}

export function HelpSearch({ placeholder = "Search questions and guides", first = "" }: { placeholder?: string; first?: string }) {
  const [q, setQ] = useState(first), [hits, setHits] = useState<SiteHit[] | null>(null), router = useRouter(), box = useRef<HTMLDivElement>(null);
  useEffect(() => { const t = q.trim(); if (t.length < 2) { setHits(null); return; } let on = true; const w = setTimeout(() => api<SiteHit[]>(`/public/site/search?q=${encodeURIComponent(t)}`).then((h) => on && setHits(h)).catch(() => on && setHits([])), 220); return () => { on = false; clearTimeout(w); }; }, [q]);
  return (
    <div className="s-search" ref={box}><form role="search" onSubmit={(e) => { e.preventDefault(); if (hits?.[0]) router.push(hits[0].href); }}><Search className="size-5" aria-hidden /><input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={placeholder} aria-label={placeholder} maxLength={200} /></form>
      {hits && <div className="hits" role="status">{hits.length ? hits.slice(0, 8).map((h) => <SiteLink key={h.key} href={h.href}>{h.type === "faq" ? <MessageCircleQuestion className="size-5" aria-hidden /> : <BookOpen className="size-5" aria-hidden />}<span><b>{h.title}</b><small>{h.type === "faq" ? "Question" : "Guide"}</small></span></SiteLink>) : <p>Nothing found for “{q.trim()}”. Try other words, or <SiteLink href="/contact?topic=support">ask our support team</SiteLink>.</p>}</div>}</div>
  );
}

export function Helpful({ slug }: { slug: string }) {
  const [said, setSaid] = useState<boolean | null>(null), [text, setText] = useState(""), [done, setDone] = useState(false), [error, setError] = useState("");
  const send = (helpful: boolean, comment = "") => post(`/public/site/articles/${slug}/feedback`, { helpful, comment }).then(() => { setSaid(helpful); setError(""); if (helpful || comment) setDone(true); }).catch((e: Error) => setError(e.message));
  if (done) return <div className="s-helpful" role="status"><b>Thank you for your answer.</b></div>;
  return (
    <div className="s-helpful"><b>Was this article helpful?</b><div className="s-buttons"><button type="button" className="s-btn soft" aria-pressed={said === true} onClick={() => void send(true)}><ThumbsUp className="size-4" aria-hidden />Helpful</button><button type="button" className="s-btn soft" aria-pressed={said === false} onClick={() => void send(false)}><ThumbsDown className="size-4" aria-hidden />Not helpful</button></div>
      {said === false && <form onSubmit={(e) => { e.preventDefault(); void send(false, text.trim()); }}><label htmlFor="s-why">What was missing?</label><textarea id="s-why" rows={3} maxLength={1000} value={text} onChange={(e) => setText(e.target.value)} /><button type="submit" className="s-btn main" disabled={!text.trim()}>Send</button></form>}{error && <p className="err" role="alert">{error}</p>}</div>
  );
}
