"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Maximize, Pause, Play, RotateCcw, Volume2, VolumeX, X } from "lucide-react";
import { still } from "./motion";
import { track } from "./Measure";

export interface FilmData { video: string; small: string; image: string; name: string; length: number; story: string }
const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
const embed = (u: string) => { const y = /(?:youtube(?:-nocookie)?\.com\/(?:watch\?(?:.*&)?v=|embed\/|shorts\/)|youtu\.be\/)([\w-]{6,20})/.exec(u), v = /vimeo\.com\/(?:video\/)?(\d+)/.exec(u); return y ? `https://www.youtube-nocookie.com/embed/${y[1]}?autoplay=1&rel=0` : v ? `https://player.vimeo.com/video/${v[1]}?autoplay=1&dnt=1` : null; };

/** The picture that opens the film. A short silent extract moves while it is on the screen; sound comes only after a click. */
export function Film({ film }: { film: FilmData }) {
  const [open, setOpen] = useState<DOMRect | null>(null), [live, setLive] = useState(false), box = useRef<HTMLButtonElement>(null), clip = useRef<HTMLVideoElement>(null);
  const own = film.video.startsWith("/site/film/");
  const show = useCallback(() => { setOpen(box.current?.getBoundingClientRect() ?? null); track("film_play"); }, []);
  useEffect(() => {
    const slow = (navigator as { connection?: { saveData?: boolean } }).connection?.saveData;
    if (!own || still() || slow) return;
    const o = new IntersectionObserver(([e]) => { if (e.isIntersecting) { setLive(true); void clip.current?.play().catch(() => undefined); } else clip.current?.pause(); }, { threshold: 0.4 });
    if (box.current) o.observe(box.current); return () => o.disconnect();
  }, [own, live]);
  // "Watch SampBidx Film" anywhere on the page scrolls here and opens the film.
  useEffect(() => {
    const f = (e: MouseEvent) => { if (!(e.target as Element).closest?.('a[href="#film"], a[href="/#film"]') || !box.current) return; e.preventDefault(); box.current.scrollIntoView({ block: "center", behavior: still() ? "auto" : "smooth" }); setTimeout(show, still() ? 0 : 650); };
    document.addEventListener("click", f, true); return () => document.removeEventListener("click", f, true);
  }, [show]);
  return <>
    <button ref={box} type="button" className="s-film" onClick={show} aria-label={`Play the film: ${film.name}`}>
      {film.image && <img src={film.image} alt="" width={1920} height={1080} loading="lazy" decoding="async" />}
      {live && !open && <video ref={clip} src="/site/film/preview.mp4" muted loop playsInline preload="none" autoPlay aria-hidden tabIndex={-1} />}
      <span className="go"><Play aria-hidden /><span><b>Watch the film</b><small>{film.length ? `${clock(film.length)}, with sound` : "With sound"}</small></span></span>
    </button>
    {film.story && <details className="s-story"><summary>Read the film instead</summary><p>{film.story}</p></details>}
    {open && createPortal(<Theatre film={film} from={open} onClose={() => { setOpen(null); requestAnimationFrame(() => box.current?.focus({ preventScroll: true })); }} />, document.querySelector(".site") ?? document.body)}
  </>;
}

function Theatre({ film, from, onClose }: { film: FilmData; from: DOMRect; onClose: () => void }) {
  const box = useRef<HTMLDialogElement>(null), frame = useRef<HTMLDivElement>(null), v = useRef<HTMLVideoElement>(null), bar = useRef<number>(0), [run, setRun] = useState(false), [mute, setMute] = useState(false), [at, setAt] = useState(0), [all, setAll] = useState(film.length || 1), [end, setEnd] = useState(false), [idle, setIdle] = useState(false), [fail, setFail] = useState(false), page = embed(film.video);
  const wake = () => { setIdle(false); clearTimeout(bar.current); bar.current = window.setTimeout(() => setIdle(true), 2600); };
  const close = () => {
    v.current?.pause(); const f = frame.current; if (!f || still()) return onClose();
    const r = f.getBoundingClientRect(); box.current?.classList.add("bye"); f.animate([{ transform: "none", opacity: 1 }, { transform: `translate(${from.left - r.left}px, ${from.top - r.top}px) scale(${from.width / r.width}, ${from.height / r.height})`, opacity: 0 }], { duration: 320, easing: "cubic-bezier(.4,0,.2,1)", fill: "forwards" }).onfinish = onClose;
  };
  useEffect(() => {
    const d = box.current!; d.showModal(); wake();
    // The film opens with the click of a person, so it may have sound. A browser that refuses gets it silent, with the button in view.
    void v.current?.play().catch(() => { if (v.current) { v.current.muted = true; setMute(true); void v.current.play().catch(() => undefined); } });
    const f = frame.current; if (f && !still()) { const r = f.getBoundingClientRect(); f.animate([{ transform: `translate(${from.left - r.left}px, ${from.top - r.top}px) scale(${from.width / r.width}, ${from.height / r.height})` }, { transform: "none" }], { duration: 460, easing: "cubic-bezier(.2,.8,.2,1)" }); }
    document.documentElement.style.overflow = "hidden"; return () => { document.documentElement.style.overflow = ""; clearTimeout(bar.current); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const toggle = () => { const x = v.current; if (!x) return; if (x.paused) void x.play(); else x.pause(); }, jump = (s: number) => { if (v.current) { v.current.currentTime = Math.max(0, Math.min(all, s)); setAt(v.current.currentTime); } };
  const full = () => { const f = frame.current as (HTMLDivElement & { webkitRequestFullscreen?: () => void }) | null, x = v.current as (HTMLVideoElement & { webkitEnterFullscreen?: () => void }) | null; if (document.fullscreenElement) void document.exitFullscreen(); else if (f?.requestFullscreen) void f.requestFullscreen(); else x?.webkitEnterFullscreen?.(); };
  const keys = (e: React.KeyboardEvent) => { wake(); if ((e.target as Element).tagName === "INPUT" || page) return; if (e.key === " " || e.key === "k") { if ((e.target as Element).tagName === "BUTTON" && e.key === " ") return; e.preventDefault(); toggle(); } if (e.key === "ArrowRight") jump(at + 5); if (e.key === "ArrowLeft") jump(at - 5); if (e.key === "m") setMute((m) => !m); if (e.key === "f") full(); };
  return (
    <dialog ref={box} className="s-theatre" aria-label={film.name} onCancel={(e) => { e.preventDefault(); close(); }} onKeyDown={keys} onPointerMove={wake} onClick={(e) => { if (e.target === box.current) close(); }}>
      <div ref={frame} className={`frame ${idle && run ? "idle" : ""}`}>
        {page ? <iframe src={page} title={film.name} allow="autoplay; fullscreen; picture-in-picture" allowFullScreen /> : <>
          <video ref={v} poster={film.image || undefined} playsInline muted={mute} preload="auto" onClick={toggle} onPlay={() => { setRun(true); setEnd(false); }} onPause={() => setRun(false)} onEnded={() => { setEnd(true); setRun(false); setIdle(false); }} onTimeUpdate={(e) => setAt(e.currentTarget.currentTime)} onLoadedMetadata={(e) => setAll(e.currentTarget.duration || film.length)}>
            {film.small && <source src={film.small} media="(max-width: 900px)" />}<source src={film.video} onError={() => setFail(true)} />
          </video>
          {fail && <p className="fail" role="alert">The film cannot be played in this browser. Close this window and choose “Read the film instead”.</p>}
          {end && <div className="end"><button type="button" onClick={() => { jump(0); void v.current?.play(); }}><RotateCcw aria-hidden />Play again</button></div>}
          <div className="ctl">
            <button type="button" onClick={toggle} aria-label={run ? "Pause" : "Play"}>{run ? <Pause aria-hidden /> : <Play aria-hidden />}</button>
            <input type="range" min={0} max={all} step={0.1} value={at} aria-label="Position in the film" aria-valuetext={`${clock(at)} of ${clock(all)}`} style={{ "--at": `${(at / all) * 100}%` } as React.CSSProperties} onChange={(e) => jump(Number(e.target.value))} />
            <span className="time">{clock(at)} / {clock(all)}</span>
            <button type="button" onClick={() => setMute(!mute)} aria-label={mute ? "Turn the sound on" : "Turn the sound off"}>{mute ? <VolumeX aria-hidden /> : <Volume2 aria-hidden />}</button>
            <button type="button" onClick={() => { jump(0); void v.current?.play(); }} aria-label="Play from the beginning"><RotateCcw aria-hidden /></button>
            <button type="button" onClick={full} aria-label="Full screen"><Maximize aria-hidden /></button>
          </div></>}
        <button type="button" className="x" onClick={close} aria-label="Close the film"><X aria-hidden /></button>
      </div>
    </dialog>
  );
}
