"use client";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { ArrowRight, ChevronLeft, ChevronRight, Expand, X, ZoomIn, ZoomOut } from "lucide-react";
import { still } from "./motion";
import { tabKeys } from "./interactive";
import { Crop, Icon, Points, Shot, SiteLink, Window } from "./parts";

export interface Screen { key: string; title: string; text: string; points: string[]; who: string; image: string; dark: string; tone: string }
const altOf = (s: Pick<Screen, "title">) => `${s.title} in SampBidx, shown with an invented company`;

/** The product at the top of the homepage. Three people, three start pages, the same records. */
export function HeroStage({ screens }: { screens: (Screen & { role: string })[] }) {
  const [i, setI] = useState(0), s = screens[i]; if (!s) return null;
  return (
    <div className="s-stage" id="product">
      {screens.length > 1 && <div className="roles" role="tablist" aria-label="Whose workspace" onKeyDown={tabKeys(screens.length, i, setI)}>{screens.map((x, n) => <button key={x.key} id={`r-${x.key}`} type="button" role="tab" aria-selected={n === i} aria-controls="s-role" tabIndex={n === i ? 0 : -1} onClick={() => setI(n)}>{x.role}</button>)}</div>}
      <div id="s-role" role="tabpanel" aria-labelledby={`r-${s.key}`}><Window title={`SampBidx, ${s.title}`}><div key={s.key} className={i || screens.length < 2 ? "swap" : ""}><Shot src={s.image} dark={s.dark} alt={altOf(s)} eager={i === 0} sizes="(max-width: 1320px) 94vw, 1240px" /></div></Window></div>
    </div>
  );
}

export interface Usp { key: string; title: string; text: string; problem: string; points: string[]; icon: string; image: string; x: number; y: number; zoom: number; href: string }
/** The reasons as an index: one reads the list, and the screen beside it moves to the place that proves the point. */
export function UspIndex({ items }: { items: Usp[] }) {
  const [i, setI] = useState(0), cur = items[Math.max(0, i)];
  return (
    <div className="s-index">
      <ul>{items.map((u, n) => (
        <li key={u.key} className={n === i ? "on" : ""}>
          <h3><button type="button" aria-expanded={n === i} aria-controls={`u-${u.key}`} onClick={() => setI(n)}><Icon name={u.icon} className="size-5" />{u.title}<i aria-hidden /></button></h3>
          <div id={`u-${u.key}`} className="more" inert={n !== i}><div><p>{u.text}</p>{u.problem && <p className="why">{u.problem}</p>}<Points items={u.points} />{u.image && n === i && <div className="inline"><Crop src={u.image} x={u.x} y={u.y} zoom={Math.max(u.zoom, 190)} alt={`${u.title}: the screen in SampBidx`} /></div>}{u.href && <SiteLink href={u.href} className="s-go">Read more<span className="sr-only"> about {u.title}</span><ArrowRight className="size-4" aria-hidden /></SiteLink>}</div></div>
        </li>))}</ul>
      <div className="show" aria-hidden>{cur?.image && <Window title={cur.title}><div key={cur.key} className="swap"><Crop src={cur.image} x={cur.x} y={cur.y} zoom={cur.zoom} alt="" /></div></Window>}</div>
    </div>
  );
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
      <div className={`ground tone-${s.tone || "slate"}`} onPointerDown={(e) => { from.current = e.pointerType === "touch" ? e.clientX : null; }} onPointerUp={(e) => { const d = from.current === null ? 0 : e.clientX - from.current; from.current = null; if (Math.abs(d) > 60) pick(i + (d < 0 ? 1 : -1)); }}>
        <div id="s-screen" role="tabpanel" aria-labelledby={`t-${s.key}`} key={s.key} className="swap">
          <button type="button" className="pic" onClick={() => setBig(true)} aria-label={`${s.title}: Enlarge`}><Window title={s.title}><Shot src={s.image} dark={s.dark} alt={altOf(s)} sizes="(max-width: 1100px) 92vw, 980px" /></Window><span className="zoom"><Expand className="size-4" aria-hidden />Enlarge</span></button>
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
