"use client";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { ArrowRight, ChevronLeft, ChevronRight, Expand, Pause, Play, RotateCcw, X, ZoomIn, ZoomOut } from "lucide-react";
import { Board, type Tone } from "./Board";
import { still } from "./motion";
import { tabKeys, useSeen } from "./interactive";
import { Device, Icon, Points, Shot, SiteLink } from "./parts";
import { Turn } from "./Turn";

export interface Screen { key: string; title: string; text: string; points: string[]; who: string; image: string; dark: string; tone: string }
const altOf = (s: Pick<Screen, "title">) => `${s.title} in SampBidx, shown with an invented company`;

/** The opening. The laptop shows four parts of the product; with each one the room behind it turns into another colour. */
export function Hero({ screens, children }: { screens: (Screen & { name: string })[]; children: ReactNode }) {
  const [i, setI] = useState(0), [run, setRun] = useState(true), [ref, seen] = useSeen<HTMLDivElement>(), s = screens[i], many = screens.length > 1;
  useEffect(() => { if (!run || !many || !seen || still()) return; const t = setTimeout(() => setI((i + 1) % screens.length), 5600); return () => clearTimeout(t); }, [run, seen, i, many, screens.length]);
  const pick = (n: number) => { setRun(false); setI(n); }, tone = ((i % 4) + 1) as Tone;
  return (
    <section className={`room r${tone} first s-hero`}>
      <Board tone={tone} edge="bottom" />
      <div className="s-wrap">
        <div className="txt">{children}</div>
        {s && <div className="s-stage" id="product" ref={ref} data-wave>
          <div id="s-part" role={many ? "tabpanel" : undefined} aria-labelledby={many ? `h-${s.key}` : undefined}><Device src={s.image} alt={altOf(s)}><Turn src={s.image} dark={s.dark} alt={altOf(s)} eager sizes="(max-width: 1020px) 84vw, 760px" /></Device></div>
          {many && <div className="picks"><div role="tablist" aria-label="Parts of SampBidx" onKeyDown={tabKeys(screens.length, i, pick)}>{screens.map((x, n) => <button key={x.key} id={`h-${x.key}`} type="button" role="tab" aria-selected={n === i} aria-controls="s-part" tabIndex={n === i ? 0 : -1} className={run && seen && n === i ? "run" : ""} onClick={() => pick(n)}>{x.name}</button>)}</div>
            <button type="button" className="hold" aria-label={run ? "Stop changing the screens" : "Change the screens by themselves"} onClick={() => setRun(!run)}>{run ? <Pause aria-hidden /> : <Play aria-hidden />}</button></div>}
        </div>}
      </div>
    </section>
  );
}

/** A number that turns to its value like the board in a station. */
export function Flap({ n }: { n: number }) {
  const [v, setV] = useState(n), [ref, seen] = useSeen<HTMLSpanElement>(), ran = useRef(false);
  useEffect(() => { if (!seen || ran.current) return; ran.current = true; if (still() || n < 2) return; let k = 0; const steps = Math.min(n, 16), t = setInterval(() => { k++; setV(Math.round(n * (1 - (1 - k / steps) ** 2))); if (k >= steps) clearInterval(t); }, 75); return () => clearInterval(t); }, [seen, n]);
  return <span ref={ref} className="flap" aria-hidden>{String(v).padStart(String(n).length, "0").split("").map((c, k) => <b key={`${k}${c}`}>{c}</b>)}</span>;
}

export interface Usp { key: string; title: string; text: string; problem: string; points: string[]; icon: string; image: string; href: string }
/** The reasons as a wall of tiles. Each one turns over and says what is behind it. */
export function UspWall({ items }: { items: Usp[] }) {
  const [on, setOn] = useState<string>(""), [big, setBig] = useState<Usp | null>(null), box = useRef<HTMLUListElement>(null);
  const turn = (k: string) => { setOn(k); requestAnimationFrame(() => box.current?.querySelector<HTMLElement>(k ? `[data-k="${k}"] .back button` : `[data-k="${on}"] .front`)?.focus({ preventScroll: true })); };
  return <>
    <ul className="s-wall" ref={box}>{items.map((u, n) => { const open = on === u.key; return (
      <li key={u.key} data-k={u.key} className={`c${(n % 4) + 1}${open ? " on" : ""}`}><div className="card3">
        <h3><button type="button" className="front" aria-expanded={open} inert={open} onClick={() => turn(u.key)}><Icon name={u.icon} className="size-8" /><span>{u.title}</span><i aria-hidden>Turn over</i></button></h3>
        <div className="back" inert={!open}><p>{u.text}</p>{u.problem && <p>{u.problem}</p>}<Points items={u.points} /><div className="end">{u.image && <button type="button" onClick={() => setBig(u)}><Expand aria-hidden />See the screen</button>}{u.href && <SiteLink href={u.href}>Read more<span className="sr-only"> about {u.title}</span><ArrowRight aria-hidden /></SiteLink>}<button type="button" className="again" aria-label={`Turn back: ${u.title}`} onClick={() => turn("")}><RotateCcw aria-hidden /></button></div></div>
      </div></li>); })}</ul>
    {big && <Large s={{ ...big, who: "", dark: "", tone: "" }} onClose={() => setBig(null)} />}
  </>;
}

/** A laptop that holds two screens of one workspace, and the same workspace on a phone beside it. */
export function Pair({ one, two, oneName, twoName, title }: { one: string; two: string; oneName: string; twoName: string; title: string }) {
  const [b, setB] = useState(false), src = b && two ? two : one, name = b ? twoName : oneName, alt = `${title} in SampBidx: ${name}`;
  return <div className="pair"><div><Device src={src} alt={alt} opens><Turn src={src} alt={alt} sizes="(max-width: 1020px) 84vw, 700px" /></Device>
    {two && <div className="two" role="group" aria-label={`Screens of the ${title}`}><button type="button" aria-pressed={!b} onClick={() => setB(false)}>{oneName}</button><button type="button" aria-pressed={b} onClick={() => setB(true)}>{twoName}</button></div>}</div>
    <Device kind="phone" src={one} alt={`The ${title} on a phone`} className="s-rise" /></div>;
}

/** The gallery of real screens. Each one stands on a ground of its own; a click opens it large. */
export function Gallery({ screens, inner }: { screens: Screen[]; /** On a page of its own the address names the screen */ inner?: boolean }) {
  const [i, setI] = useState(0), [big, setBig] = useState(false), s = screens[Math.min(i, screens.length - 1)], strip = useRef<HTMLDivElement>(null), box = useRef<HTMLDivElement>(null), from = useRef<number | null>(null);
  const pick = (n: number) => { const x = (n + screens.length) % screens.length; setI(x); const t = strip.current, b = t?.children[x] as HTMLElement | undefined; if (t && b) t.scrollTo({ left: b.offsetLeft - t.clientWidth / 2 + b.clientWidth / 2, behavior: still() ? "auto" : "smooth" }); };
  useEffect(() => { const h = () => { const n = screens.findIndex((x) => `#${x.key}` === location.hash); if (n >= 0) { pick(n); box.current?.scrollIntoView({ block: "center" }); } }; h(); addEventListener("hashchange", h); return () => removeEventListener("hashchange", h); }, [screens]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!s) return null;
  const many = screens.length > 1;
  return (
    <div className="s-gallery" ref={box}>
      <div className={`ground tone-${s.tone || "slate"}`} data-wave onPointerDown={(e) => { from.current = e.pointerType === "touch" ? e.clientX : null; }} onPointerUp={(e) => { const d = from.current === null ? 0 : e.clientX - from.current; from.current = null; if (Math.abs(d) > 60) pick(i + (d < 0 ? 1 : -1)); }}>
        <div id="s-screen" role="tabpanel" aria-labelledby={`t-${s.key}`}>
          <button type="button" className="pic" onClick={() => setBig(true)} aria-label={`${s.title}: Enlarge`}><Device src={s.image} alt={altOf(s)}><Turn src={s.image} dark={s.dark} alt={altOf(s)} sizes="(max-width: 1100px) 84vw, 900px" /></Device></button>
        </div>
      </div>
      <div className="about" key={`${s.key}-t`}><div><h3>{s.title}</h3><p>{s.text}</p></div><div><Points items={s.points} />{s.who && <p className="who">Used by: {s.who}</p>}</div>
        {many && <div className="nav"><button type="button" className="s-round" aria-label="Previous screen" onClick={() => pick(i - 1)}><ChevronLeft className="size-5" /></button><span>{i + 1} of {screens.length}</span><button type="button" className="s-round" aria-label="Next screen" onClick={() => pick(i + 1)}><ChevronRight className="size-5" /></button></div>}</div>
      {many && <div ref={strip} className="strip" role="tablist" aria-label="Screens of SampBidx" onKeyDown={tabKeys(screens.length, i, pick)}>{screens.map((x, n) => <button key={x.key} id={`t-${x.key}`} data-screen={inner ? x.key : undefined} type="button" role="tab" aria-selected={n === i} aria-controls="s-screen" tabIndex={n === i ? 0 : -1} onClick={() => pick(n)}><Shot src={x.image} alt="" sizes="180px" /><span>{x.title}</span></button>)}</div>}
      {big && <Large s={s} onClose={() => setBig(false)} go={many ? (d) => pick(i + d) : undefined} />}
    </div>
  );
}

function Large({ s, onClose, go }: { s: Screen; onClose: () => void; go?: (d: number) => void }) {
  const box = useRef<HTMLDialogElement>(null), view = useRef<HTMLDivElement>(null), [near, setNear] = useState(false), drag = useRef<{ x: number; y: number; l: number; t: number; moved: boolean } | null>(null), dark = typeof document !== "undefined" && !!document.querySelector(".site.mode-dark") && s.dark;
  useEffect(() => { box.current?.showModal(); document.documentElement.style.overflow = "hidden"; return () => { document.documentElement.style.overflow = ""; }; }, []);
  useEffect(() => setNear(false), [s.key]);
  const zoom = (x = 0.5, y = 0.5) => { setNear(!near); requestAnimationFrame(() => { const v = view.current; if (v) v.scrollTo({ left: v.scrollWidth * x - v.clientWidth / 2, top: v.scrollHeight * y - v.clientHeight / 2 }); }); };
  const step = (d: number): ReactNode => go && <button type="button" className={`step ${d < 0 ? "l" : "r"}`} aria-label={d < 0 ? "Previous screen" : "Next screen"} onClick={() => go(d)}>{d < 0 ? <ChevronLeft aria-hidden /> : <ChevronRight aria-hidden />}</button>;
  return createPortal(
    <dialog ref={box} className="s-large" aria-label={s.title} onCancel={(e) => { e.preventDefault(); onClose(); }} onClick={(e) => e.target === box.current && onClose()} onKeyDown={(e) => { if (near) return; if (e.key === "ArrowRight") go?.(1); if (e.key === "ArrowLeft") go?.(-1); }}>
      <header><b>{s.title}</b><button type="button" onClick={() => zoom()} aria-pressed={near}>{near ? <ZoomOut aria-hidden /> : <ZoomIn aria-hidden />}{near ? "Whole screen" : "Zoom in"}</button><button type="button" onClick={onClose} aria-label="Close"><X aria-hidden /></button></header>
      <div ref={view} className={`view ${near ? "near" : ""}`} tabIndex={near ? 0 : -1}
        onPointerDown={(e) => { const v = view.current; if (near && v && e.pointerType === "mouse") { drag.current = { x: e.clientX, y: e.clientY, l: v.scrollLeft, t: v.scrollTop, moved: false }; v.setPointerCapture(e.pointerId); } }} onPointerMove={(e) => { const d = drag.current; if (d && view.current) { if (Math.abs(e.clientX - d.x) + Math.abs(e.clientY - d.y) > 5) d.moved = true; view.current.scrollLeft = d.l - (e.clientX - d.x); view.current.scrollTop = d.t - (e.clientY - d.y); } }}
        onPointerUp={(e) => { const d = drag.current; drag.current = null; if (d?.moved) return; const img = (e.target as Element).closest?.("img") ?? view.current?.querySelector("img"); const r = img?.getBoundingClientRect(); if (r && e.clientX > r.left && e.clientX < r.right && e.clientY > r.top && e.clientY < r.bottom) zoom((e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height); }}>
        <img src={dark || s.image} alt={altOf(s)} width={2000} height={1250} draggable={false} /></div>
      {!near && step(-1)}{!near && step(1)}
    </dialog>, document.querySelector(".site") ?? document.body);
}
