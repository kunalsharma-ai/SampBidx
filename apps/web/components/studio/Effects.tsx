"use client";
import { useEffect, useRef } from "react";
import { useReducedMotion } from "motion/react";
import type { Dress } from "@/lib/look";

type P = { x: number; y: number; r: number; vx: number; vy: number; a: number; s: number; c: string; k: number };
const COUNT: Record<string, number> = { particles: 16, confetti: 22, snow: 26, lights: 9, petals: 14, colours: 5, lanterns: 5 };

/** One light canvas behind the page. It stops when the tab is hidden, after its time is over, and never starts when the person wants less movement. */
export function EffectsLayer({ effects, fixed = true }: { effects: Dress["effects"]; fixed?: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null); const calm = useReducedMotion(); const key = JSON.stringify(effects);
  useEffect(() => {
    const cv = ref.current; const g = cv?.getContext("2d"); const list = JSON.parse(key) as Dress["effects"]; if (!cv || !g || calm || !list.length || document.documentElement.classList.contains("anim-off")) return;
    let w = 0, h = 0, frame = 0, last = 0, alive = true; const dpr = Math.min(window.devicePixelRatio || 1, 1.5); let seed = 7; const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    const size = () => { const b = cv.getBoundingClientRect(); w = b.width; h = b.height; cv.width = w * dpr; cv.height = h * dpr; g.setTransform(dpr, 0, 0, dpr, 0, 0); };
    size(); const small = w < 700 ? 0.55 : 1;
    const born = (kind: string, c: string[], anywhere: boolean): P => { const up = kind === "lanterns" || kind === "particles"; const col = c[Math.floor(rnd() * c.length)]; const base = { x: rnd() * w, a: rnd() * 6.28, s: (rnd() - 0.5) * 0.05, c: col, k: rnd() };
      const y = anywhere ? rnd() * h : up ? h + 40 : -40; const speed: Record<string, number> = { particles: -0.22, confetti: 1.9, snow: 0.75, petals: 0.85, lanterns: -0.42, lights: 0, colours: 0 }; const r: Record<string, number> = { particles: 1.6, confetti: 5, snow: 2.2, petals: 7, lanterns: 13, lights: 90, colours: 120 };
      return { ...base, y, r: r[kind] * (0.6 + base.k * 0.8), vx: (rnd() - 0.5) * 0.5, vy: speed[kind] * (0.6 + base.k * 0.8) }; };
    const groups = list.map((e) => ({ e, from: performance.now(), p: Array.from({ length: Math.round(COUNT[e.key] * e.intensity * small) }, () => born(e.key, e.colors, e.key !== "confetti")) }));
    const draw = (now: number) => {
      if (!alive) return; frame = requestAnimationFrame(draw); if (now - last < 24) return; const step = Math.min(3, (now - last) / 16.7 || 1); last = now; g.clearRect(0, 0, w, h); let busy = false;
      for (const q of groups) {
        const { e } = q; const age = (now - q.from) / 1000; const rest = e.every * 60; const cycle = e.duration ? (rest ? age % (e.duration + rest) : age) : 0; if (e.duration && cycle > e.duration + 1.5) { if (rest) busy = true; continue; }
        busy = true; const fade = Math.min(1, age / 1.2) * (e.duration ? Math.max(0, Math.min(1, (e.duration - cycle) / 1.5 + 1)) : 1);
        for (let i = 0; i < q.p.length; i++) {
          const p = q.p[i]; p.a += p.s * step; p.y += p.vy * step; p.x += (p.vx + (e.key === "snow" || e.key === "petals" ? Math.sin(p.a + now / 1400) * 0.5 : 0)) * step; if (p.y > h + 60 || p.y < -80 || p.x < -90 || p.x > w + 90) { q.p[i] = born(e.key, e.colors, false); continue; }
          g.save(); g.translate(p.x, p.y); g.fillStyle = p.c;
          switch (e.key) {
            case "snow": g.globalAlpha = 0.75 * fade; g.fillStyle = "#ffffff"; g.shadowColor = "rgba(90,120,190,.7)"; g.shadowBlur = 3; g.beginPath(); g.arc(0, 0, p.r, 0, 7); g.fill(); break;
            case "confetti": g.globalAlpha = 0.9 * fade; g.rotate(p.a * 6); g.scale(1, Math.cos(now / 260 + p.a * 5)); if (p.k > 0.75) { g.beginPath(); g.arc(0, 0, p.r * 0.6, 0, 7); g.fill(); } else g.fillRect(-p.r / 2, -p.r * 0.8, p.r, p.r * 1.6); break;
            case "petals": g.globalAlpha = 0.75 * fade; g.rotate(p.a + Math.sin(now / 900 + p.k * 9)); g.beginPath(); g.moveTo(0, -p.r); g.quadraticCurveTo(p.r, 0, 0, p.r); g.quadraticCurveTo(-p.r * 0.7, 0, 0, -p.r); g.fill(); break;
            case "lanterns": { g.globalAlpha = 0.85 * fade; const gl = g.createRadialGradient(0, 0, 0, 0, 0, p.r * 3); gl.addColorStop(0, "rgba(255,190,90,.45)"); gl.addColorStop(1, "rgba(255,190,90,0)"); g.fillStyle = gl; g.fillRect(-p.r * 3, -p.r * 3, p.r * 6, p.r * 6); g.fillStyle = p.c; g.beginPath(); g.moveTo(-p.r * 0.7, -p.r); g.quadraticCurveTo(-p.r * 1.1, 0, -p.r * 0.5, p.r); g.lineTo(p.r * 0.5, p.r); g.quadraticCurveTo(p.r * 1.1, 0, p.r * 0.7, -p.r); g.fill(); g.fillStyle = "rgba(255,236,170,.9)"; g.fillRect(-p.r * 0.35, p.r * 0.45, p.r * 0.7, p.r * 0.5); break; }
            case "lights": case "colours": { const beat = 0.5 + 0.5 * Math.sin(now / (e.key === "lights" ? 1300 : 2600) + p.k * 9); g.globalAlpha = (e.key === "lights" ? 0.26 : 0.2) * beat * fade; const gr = g.createRadialGradient(0, 0, 0, 0, 0, p.r); gr.addColorStop(0, p.c); gr.addColorStop(1, `${p.c}00`); g.fillStyle = gr; g.beginPath(); g.arc(0, 0, p.r, 0, 7); g.fill(); if (e.key === "lights") { g.globalAlpha = beat * 0.8 * fade; g.fillStyle = "#fff"; g.beginPath(); g.arc(0, 0, 1.7, 0, 7); g.fill(); } break; }
            default: g.globalAlpha = (0.35 + 0.45 * Math.abs(Math.sin(now / 1200 + p.k * 9))) * fade; g.beginPath(); g.arc(0, 0, p.r, 0, 7); g.fill();
          }
          g.restore();
        }
      }
      if (!busy) { cancelAnimationFrame(frame); alive = false; g.clearRect(0, 0, w, h); }
    };
    const start = () => { cancelAnimationFrame(frame); if (!document.hidden && alive) { last = performance.now(); frame = requestAnimationFrame(draw); } }; start();
    const seen = () => (document.hidden ? cancelAnimationFrame(frame) : start()); document.addEventListener("visibilitychange", seen); const ro = new ResizeObserver(size); ro.observe(cv);
    return () => { alive = false; cancelAnimationFrame(frame); document.removeEventListener("visibilitychange", seen); ro.disconnect(); };
  }, [key, calm]);
  if (!effects.length || calm) return null;
  return <canvas ref={ref} aria-hidden data-effects={effects.map((e) => e.key).join(" ")} className={`pointer-events-none inset-0 h-full w-full ${fixed ? "fixed z-[5] opacity-55" : "absolute"}`} />;
}
