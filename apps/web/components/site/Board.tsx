"use client";
import { useEffect, useRef } from "react";
import { still } from "./motion";

export type Tone = 1 | 2 | 3 | 4 | "night";
type Rgb = [number, number, number];
const hex = (v: string): Rgb => { const h = v.trim().replace("#", ""); return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) || 0) as Rgb; };
const mix = (a: Rgb, b: Rgb, t: number): Rgb => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const css = (c: Rgb) => `rgb(${c[0] | 0} ${c[1] | 0} ${c[2] | 0})`;
const WHITE: Rgb = [255, 255, 255], BLACK: Rgb = [0, 0, 0], FLIP = 620;
const noise = (x: number, y: number) => { const n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return n - Math.floor(n); };

/**
 * The wall of tiles behind every room in full colour. The edge of a room builds itself from tiles while one scrolls to it,
 * tiles light up under the pointer, and when the room gets another colour the tiles turn over in a wave.
 * It is decoration only: the colour of the room also stands in the style sheet (`.room`), so a page without it reads the same.
 */
export function Board({ tone, edge = "top", under, quiet }: { tone: Tone; edge?: "top" | "bottom" | "both"; /** The room above this one, whose colour shows between the tiles */ under?: Tone; quiet?: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null), want = useRef(tone), paint = useRef<(t: Tone) => void>(() => undefined);
  useEffect(() => { want.current = tone; paint.current(tone); }, [tone]);
  useEffect(() => {
    const cv = ref.current, room = cv?.parentElement, site = cv?.closest<HTMLElement>(".site"), g = cv?.getContext("2d"); if (!cv || !room || !site || !g) return;
    const calm = still() || !!quiet, name = (t: Tone) => (t === "night" ? "--night" : `--room${t}`), read = (t: Tone) => hex(getComputedStyle(site).getPropertyValue(name(t)));
    let w = 0, h = 0, cell = 72, cols = 0, rows = 0, left = 0, raf = 0, seen = false, last = 0, now = read(want.current), old = now, turn = -1e9, px = -1e4, py = -1e4, ox = 0, oy = 0, glow = 0, aim = 0; const flash = new Map<number, number>();
    const size = () => {
      const r = room.getBoundingClientRect(), d = Math.min(devicePixelRatio || 1, 1.5); w = r.width; h = r.height; cell = parseFloat(getComputedStyle(room).getPropertyValue("--cell")) || 72;
      cv.width = Math.round(w * d); cv.height = Math.round(h * d); g.setTransform(d, 0, 0, d, 0, 0); cols = Math.ceil(w / cell) + 1; rows = Math.ceil(h / cell) + 1; left = (w - cols * cell) / 2;
    };
    const draw = (t: number) => {
      const top = room.getBoundingClientRect().top, vh = innerHeight, p1 = calm ? 1 : Math.max(0, Math.min(1, (vh - top) / (cell * 4.5))), p2 = calm ? 1 : Math.max(0, Math.min(1, (vh - top - h + cell * 2.2) / (cell * 4)));
      const lo = Math.max(0, Math.floor(-top / cell) - 1), hi = Math.min(rows, Math.ceil((vh - top) / cell) + 1), tail = Math.floor(h / cell);
      g.clearRect(0, 0, w, h);
      if (under) { g.fillStyle = css(read(under)); g.fillRect(0, 0, w, cell * 2); }
      const solidTop = edge === "bottom" ? 0 : cell * 2, solidEnd = edge === "top" ? h : (tail - 1) * cell; g.fillStyle = css(mix(t - turn < 1600 ? old : now, BLACK, 0.07)); g.fillRect(0, solidTop, w, solidEnd - solidTop);
      let busy = false;
      for (let y = lo; y < hi; y++) for (let x = 0; x < cols; x++) {
        const n = noise(x + 3, y + 7), cx = left + x * cell, cy = y * cell; let s = 1;
        // The first and the last two rows are not full: there the room dissolves into the page
        if (edge !== "bottom" && y < 2) { const keep = y === 0 ? 0.34 : 0.72; if (n > keep) continue; s = Math.max(0, Math.min(1, (p1 - n * 0.55 - (1 - y) * 0.2) * 4)); }
        if (edge !== "top" && y >= tail - 1) { const keep = y === tail - 1 ? 0.72 : 0.34; if (n > keep || y > tail) continue; if (y === tail) { if (h - cy < cell * 0.98) continue; } s = Math.min(s, Math.max(0, Math.min(1, (p2 - n * 0.55 - (y === tail ? 0.2 : 0)) * 4))); }
        if (s <= 0) continue;
        const d = Math.hypot(cx + cell / 2 - ox, cy + cell / 2 - oy), k = Math.max(0, Math.min(1, (t - turn - d * 0.72 - n * 120) / FLIP)); if (k < 1) busy = true;
        let c = k < 0.5 ? old : now; c = n > 0.5 ? mix(c, WHITE, (n - 0.5) * 0.13) : mix(c, BLACK, (0.5 - n) * 0.16);
        const f = flash.get(y * 1000 + x); if (f !== undefined) { const q = (t - f) / 1500; if (q >= 1) flash.delete(y * 1000 + x); else { c = mix(c, WHITE, Math.sin(Math.PI * q) * 0.15); busy = true; } }
        if (glow > 0.01) { const q = 1 - Math.hypot(cx + cell / 2 - px, cy + cell / 2 - py) / (cell * 3.1); if (q > 0) c = mix(c, WHITE, q * q * 0.2 * glow); }
        const fx = k > 0 && k < 1 ? Math.abs(Math.cos(Math.PI * k)) : 1, rim = (edge !== "bottom" && y < 2) || (edge !== "top" && y >= tail - 1), a = (rim && s === 1 ? cell + 0.5 : cell - 1) * s, b = a * fx; g.fillStyle = css(c); g.fillRect(cx + (cell - b) / 2, cy + (cell - a) / 2, b, a);
      }
      return busy;
    };
    const loop = (t: number) => {
      raf = 0; if (!seen) return;
      if (!calm && t - last > 420) { last = t; flash.set(Math.floor(Math.random() * rows) * 1000 + Math.floor(Math.random() * cols), t); }
      glow += (aim - glow) * 0.12; draw(t); if (!calm || t - turn < 2600) raf = requestAnimationFrame(loop);
    };
    const go = () => { if (!raf) raf = requestAnimationFrame(loop); };
    paint.current = (t) => { const c = read(t); if (c.join() === now.join()) return; old = now; now = c; turn = still() ? -1e9 : performance.now(); const r = room.getBoundingClientRect(), from = room.querySelector("[data-wave]")?.getBoundingClientRect(); ox = from ? from.left + from.width / 2 - r.left : w / 2; oy = from ? from.top + from.height / 2 - r.top : 0; go(); };
    const io = new IntersectionObserver(([e]) => { seen = e.isIntersecting; if (seen) go(); }, { rootMargin: "80px" }), ro = new ResizeObserver(() => { size(); draw(performance.now()); go(); }), mo = new MutationObserver(() => paint.current(want.current));
    const move = (e: PointerEvent) => { if (e.pointerType !== "mouse") return; const r = room.getBoundingClientRect(); px = e.clientX - r.left; py = e.clientY - r.top; aim = 1; go(); }, leave = () => { aim = 0; }, scroll = () => seen && go();
    size(); now = old = read(want.current); draw(performance.now()); io.observe(room); ro.observe(room); mo.observe(site, { attributes: true, attributeFilter: ["data-theme"] });
    if (!calm) { room.addEventListener("pointermove", move); room.addEventListener("pointerleave", leave); } addEventListener("scroll", scroll, { passive: true });
    return () => { cancelAnimationFrame(raf); io.disconnect(); ro.disconnect(); mo.disconnect(); room.removeEventListener("pointermove", move); room.removeEventListener("pointerleave", leave); removeEventListener("scroll", scroll); };
  }, [edge, under, quiet]);
  return <canvas ref={ref} className="board" aria-hidden />;
}
