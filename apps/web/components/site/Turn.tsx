"use client";
import { useEffect, useRef, useState } from "react";
import { still } from "./motion";
import { Shot } from "./parts";

export interface Picture { src: string; dark?: string; alt: string }
const shown = (box: Element | null | undefined) => [...(box?.querySelectorAll("img") ?? [])].find((x) => x.offsetWidth > 0);

/**
 * One screen becomes the next: the picture splits into tiles that turn over in a wave, each with its part of the new
 * screen on the back. Without movement the new screen simply stands there.
 */
export function Turn({ src, dark, alt, eager, sizes }: Picture & { eager?: boolean; sizes?: string }) {
  const [cur, setCur] = useState<Picture>({ src, dark, alt }), [next, setNext] = useState<Picture | null>(null), box = useRef<HTMLDivElement>(null), tiles = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (src === cur.src) { setNext(null); return; }
    const to = { src, dark, alt }; if (still()) { setCur(to); setNext(null); return; }
    setNext((n) => { if (n && n.src !== src) setCur(n); return to; });
  }, [src]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const grid = tiles.current; if (!next || !grid || next.src === cur.src) return; let on = true;
    const go = async () => {
      const a = shown(box.current?.querySelector(".now")), b = shown(box.current?.querySelector(".new")); await Promise.race([b?.decode().catch(() => undefined), new Promise((r) => setTimeout(r, 2500))]); if (!on) return;
      if (!a || !b || !box.current) { setCur(next); return setNext(null); }
      const w = box.current.clientWidth, tall = box.current.clientHeight > w, cols = tall ? 5 : w < 560 ? 8 : 12, rows = tall ? 10 : w < 560 ? 5 : 7, runs: Promise<unknown>[] = [];
      grid.style.gridTemplate = `repeat(${rows}, 1fr) / repeat(${cols}, 1fr)`;
      for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
        const t = document.createElement("i"), face = (img: HTMLImageElement, back: boolean) => { const f = document.createElement("b"); f.style.cssText = `background:url("${img.currentSrc || img.src}") ${(x / (cols - 1)) * 100}% ${(y / (rows - 1)) * 100}% / ${cols * 100}% ${rows * 100}%${back ? ";transform:rotateY(180deg)" : ""}`; return f; };
        t.append(face(a, false), face(b, true)); grid.append(t);
        runs.push(t.animate([{ transform: "rotateY(0) scale(1)" }, { transform: "rotateY(90deg) scale(.86)", offset: 0.5 }, { transform: "rotateY(180deg) scale(1)" }], { duration: 760, delay: (x / cols + (y / rows) * 0.55) * 620 + Math.random() * 70, easing: "cubic-bezier(.5,.05,.25,1)", fill: "both" }).finished);
      }
      box.current.classList.add("on"); await Promise.all(runs).catch(() => undefined); if (on) { setCur(next); setNext(null); }
    };
    void go(); const b = box.current;
    return () => { on = false; b?.classList.remove("on"); grid.replaceChildren(); };
  }, [next]); // eslint-disable-line react-hooks/exhaustive-deps
  const both = next && next.src !== cur.src ? [cur, next] : [cur];
  return <div ref={box} className="turn">{both.map((p, i) => <div key={p.src} className={i ? "new" : "now"} aria-hidden={i > 0 || undefined}><Shot src={p.src} dark={p.dark} alt={p.alt} eager={eager || i > 0} sizes={sizes} phone /></div>)}<div ref={tiles} className="tiles" aria-hidden /></div>;
}
