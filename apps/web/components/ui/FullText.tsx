"use client";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { hostOf } from "./layer";

/** The nearest text around an element that is really shortened, with a line of dots or after some lines. */
function shortened(from: Element | null) {
  for (let e = from as HTMLElement | null, n = 0; e && e !== document.body && n < 6; e = e.parentElement, n++) {
    const s = getComputedStyle(e); const line = s.textOverflow === "ellipsis" && s.overflowX !== "visible", lines = s.webkitLineClamp !== "none" && s.webkitLineClamp !== "";
    if (line ? e.scrollWidth > e.clientWidth + 1 : lines && e.scrollHeight > e.clientHeight + 1) return e.closest("[title]") ? null : e;
  }
  return null;
}
/** With the keyboard the focus is on the link or button, and the shortened text is inside it. */
const inside = (e: Element) => shortened(e) ?? [...e.querySelectorAll(".truncate, [class*='line-clamp']")].map(shortened).find(Boolean) ?? null;

/** Shows the whole of every shortened text of the application: under the mouse, with the keyboard, and after holding a finger on it. Mounted once. */
export function FullText() {
  const [tip, setTip] = useState<{ text: string; host: Element; style: React.CSSProperties } | null>(null); const now = useRef<Element | null>(null);
  useEffect(() => {
    document.documentElement.dataset.fullText = ""; let wait = 0;
    const hide = () => { clearTimeout(wait); now.current = null; setTip(null); };
    const show = (e: HTMLElement | null, after: number) => {
      if (e === now.current) return; hide(); if (!e) return; now.current = e;
      wait = window.setTimeout(() => {
        const text = e.innerText.trim(), r = e.getBoundingClientRect(); if (!text || !e.isConnected) return; const width = Math.min(360, window.innerWidth - 16), up = r.bottom + 90 > window.innerHeight;
        setTip({ text, host: hostOf(e), style: { maxWidth: width, left: Math.max(8, Math.min(r.left, window.innerWidth - width - 8)), ...(up ? { bottom: window.innerHeight - r.top + 6 } : { top: r.bottom + 6 }) } });
      }, after);
    };
    const over = (e: PointerEvent) => { if (e.pointerType === "mouse") show(shortened(e.target as Element), 350); };
    const down = (e: PointerEvent) => { if (e.pointerType === "mouse") hide(); else show(shortened(e.target as Element), 500); };
    const focus = (e: FocusEvent) => { const t = e.target as Element; if (t.matches?.(":focus-visible") && !t.matches("input, textarea, [role=combobox]")) show(inside(t) as HTMLElement | null, 350); };
    const on = { passive: true, capture: true } as const; const pairs: [string, EventListener][] = [["pointerover", over as EventListener], ["pointerdown", down as EventListener], ["focusin", focus as EventListener], ["focusout", hide], ["scroll", hide], ["pointercancel", hide]];
    pairs.forEach(([k, f]) => document.addEventListener(k, f, on)); window.addEventListener("resize", hide);
    return () => { hide(); pairs.forEach(([k, f]) => document.removeEventListener(k, f, on)); window.removeEventListener("resize", hide); };
  }, []);
  return tip && createPortal(<div role="tooltip" data-no-translate className="full-text" style={tip.style}>{tip.text}</div>, tip.host);
}
