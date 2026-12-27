"use client";
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type RefObject } from "react";
import type { Spot } from "./state";

const EDGE = 8;
/** The header with its menus always stays free. */
const HEADER = 72;

export function useSmall() {
  const [small, setSmall] = useState(() => typeof window !== "undefined" && window.matchMedia("(max-width: 639.98px)").matches);
  useEffect(() => {
    const m = window.matchMedia("(max-width: 639.98px)"), f = () => setSmall(m.matches);
    f(); m.addEventListener("change", f);
    return () => m.removeEventListener("change", f);
  }, []);
  return small;
}

function clamp(el: HTMLElement, s: Spot): Spot {
  const w = document.documentElement.clientWidth, h = window.innerHeight;
  return { x: Math.max(EDGE, Math.min(s.x, w - el.offsetWidth - EDGE)), y: Math.max(HEADER, Math.min(s.y, h - el.offsetHeight - EDGE)) };
}

/** Lets an element float, be dragged with mouse, pen or finger and be moved with the arrow keys. It never leaves the screen. */
export function useFloat(ref: RefObject<HTMLElement | null>, saved: Spot | undefined, save: (s: Spot) => void, first: (el: HTMLElement) => Spot, on = true) {
  const [spot, setSpot] = useState<Spot | null>(null);
  const [dragging, setDragging] = useState(false);
  const grab = useRef<{ dx: number; dy: number; sx: number; sy: number; at: Spot; moved: boolean } | null>(null);
  const firstRef = useRef(first); firstRef.current = first;
  const settle = useCallback(() => { const el = ref.current; if (el && on) setSpot(clamp(el, saved ?? firstRef.current(el))); }, [ref, saved, on]);
  useLayoutEffect(settle, [settle]);
  useEffect(() => {
    const el = ref.current;
    if (!el || !on) return;
    window.addEventListener("resize", settle);
    const o = new ResizeObserver(() => { if (!grab.current) settle(); });
    o.observe(el);
    return () => { window.removeEventListener("resize", settle); o.disconnect(); };
  }, [ref, settle, on]);

  const handle = {
    onPointerDown: (e: PointerEvent<HTMLElement>) => {
      const el = ref.current;
      if (!el || !on || e.button !== 0 || (e.target as Element).closest("[data-no-drag]")) return;
      const at = spot ?? clamp(el, first(el));
      grab.current = { dx: e.clientX - at.x, dy: e.clientY - at.y, sx: e.clientX, sy: e.clientY, at, moved: false };
      e.currentTarget.setPointerCapture(e.pointerId);
    },
    onPointerMove: (e: PointerEvent<HTMLElement>) => {
      const g = grab.current, el = ref.current;
      if (!g || !el) return;
      if (!g.moved && Math.hypot(e.clientX - g.sx, e.clientY - g.sy) < 5) return;
      g.moved = true; setDragging(true);
      g.at = clamp(el, { x: e.clientX - g.dx, y: e.clientY - g.dy });
      setSpot(g.at);
    },
    onPointerUp: () => { const g = grab.current; if (g?.moved) save(g.at); setDragging(false); setTimeout(() => { if (grab.current === g) grab.current = null; }); },
    onPointerCancel: () => { if (grab.current?.moved) save(grab.current.at); grab.current = null; setDragging(false); },
  };
  const keys = (e: KeyboardEvent) => {
    const by = ({ ArrowLeft: [-24, 0], ArrowRight: [24, 0], ArrowUp: [0, -24], ArrowDown: [0, 24] } as Record<string, [number, number]>)[e.key];
    if (!by || !ref.current || !spot) return;
    e.preventDefault(); e.stopPropagation();
    save(clamp(ref.current, { x: spot.x + by[0], y: spot.y + by[1] }));
  };
  return { spot, dragging, handle, keys, /** true right after a drag, so that letting go is not a click */ moved: () => !!grab.current?.moved };
}

/** Beside what already floats at the edge of the page: the SampConnect and Quick Notes buttons, the open chat panel, the calculator and the notepad. */
export function freePlace(el: HTMLElement, x: number, y: number): Spot {
  const w = el.offsetWidth, h = el.offsetHeight, rtl = document.documentElement.dir === "rtl";
  const others = [...document.querySelectorAll('.sc-panel[data-open="true"], .sc-launcher, .qn-fab:not([data-hidden]), .qc-float')].filter((o) => o !== el).map((o) => o.getBoundingClientRect()).filter((r) => r.width);
  // Moving away from one may lead onto the next
  for (let i = 0; i <= others.length; i++) {
    const r = others.find((o) => x < o.right && x + w > o.left && y < o.bottom && y + h > o.top);
    if (!r) break;
    x = rtl ? r.right + 12 : r.left - w - 12;
  }
  return { x, y };
}

const SHEET = "sbx:sheet";
/** On a phone the calculator and Quick Notes take the same place: opening one closes the other. */
export const sheetOpened = (who: string) => { if (window.matchMedia("(max-width: 639.98px)").matches) window.dispatchEvent(new CustomEvent(SHEET, { detail: who })); };
export function useOtherSheet(me: string, close: () => void) {
  const ref = useRef(close); ref.current = close;
  useEffect(() => {
    const f = (e: Event) => { if ((e as CustomEvent<string>).detail !== me) ref.current(); };
    window.addEventListener(SHEET, f);
    return () => window.removeEventListener(SHEET, f);
  }, [me]);
}
