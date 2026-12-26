"use client";
import { ReactNode, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

/**
 * Layers of the application, from the page up. Use these numbers for everything that floats, and no others:
 *   30 header and quick menu · 40 to 46 chat, calculator, bars · 50 dialogs and the phone menu · 60 messages and flyouts · 70 dropdowns and search · 80 tooltips · 90 to 100 full-screen moments
 */

/** Colours that a part of a page gives to everything inside it. A dialog drawn elsewhere takes them along. */
const TONES = ["--accent", "--accent-2", "--accent-3", "--accent-ink", "--d1", "--d2", "--ink1", "--ink2", "--glow", "--glow2", "--s1", "--s2", "--tone", "--wk-bid", "--wk-cost", "--wk-fu", "--wk-done", "--co-royal", "--co-electric", "--co-navy", "--co-violet", "--co-cyan", "--co-ok", "--co-warn", "--co-bad", "--co-soft"];
export const hostOf = (e: Element | null) => e?.closest(".ws") ?? document.querySelector(".ws") ?? document.body;

/**
 * Draws something above the page, whatever it was written inside of. A blurred or moving parent (cards, the header, the arriving page)
 * would otherwise become its frame and cut it off.
 */
export function Layer({ open, children }: { open: boolean; children: ReactNode }) {
  const mark = useRef<HTMLSpanElement>(null); const [at, setAt] = useState<{ host: Element; tones: React.CSSProperties } | null>(null);
  useLayoutEffect(() => {
    if (!open || !mark.current) return;
    const host = hostOf(mark.current), here = getComputedStyle(mark.current), there = getComputedStyle(host); const tones: Record<string, string> = {};
    for (const t of TONES) { const v = here.getPropertyValue(t); if (v && v !== there.getPropertyValue(t)) tones[t] = v; }
    setAt({ host, tones: tones as React.CSSProperties });
  }, [open]);
  // The mark is only there until the place is known, so that it never counts as an item of a list or a grid.
  return at ? createPortal(<div className="contents" style={at.tones}>{children}</div>, at.host) : open ? <span ref={mark} hidden /> : null;
}

const stack: symbol[] = []; let undo: (() => void) | null = null;
function lockPage() {
  const html = document.documentElement, bar = window.innerWidth - html.clientWidth, was = [html.style.overflow, document.body.style.paddingInlineEnd] as const;
  html.style.overflow = "hidden"; if (bar > 0) document.body.style.paddingInlineEnd = `${bar}px`;
  return () => { [html.style.overflow, document.body.style.paddingInlineEnd] = was; };
}
const FOCUS = 'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** What every dialog does: Escape closes the newest one only, the page behind it stays still, Tab stays inside and the focus goes back afterwards. */
export function useDialog(open: boolean, onClose: () => void) {
  const box = useRef<HTMLDivElement>(null); const close = useRef(onClose); close.current = onClose;
  useEffect(() => {
    if (!open) return;
    const me = Symbol(); const before = document.activeElement as HTMLElement | null; stack.push(me); if (stack.length === 1) undo = lockPage();
    const first = requestAnimationFrame(() => { if (box.current && !box.current.contains(document.activeElement)) box.current.focus({ preventScroll: true }); });
    const keys = (e: KeyboardEvent) => {
      if (stack.at(-1) !== me || e.defaultPrevented) return; if (e.key === "Escape") return close.current(); const d = box.current; if (e.key !== "Tab" || !d || !d.contains(document.activeElement)) return;
      const all = [...d.querySelectorAll<HTMLElement>(FOCUS)].filter((x) => x.offsetParent !== null); if (!all.length) return e.preventDefault(); const now = document.activeElement;
      if (e.shiftKey && (now === all[0] || now === d)) { e.preventDefault(); all.at(-1)!.focus(); } else if (!e.shiftKey && now === all.at(-1)) { e.preventDefault(); all[0].focus(); }
    };
    window.addEventListener("keydown", keys);
    return () => { cancelAnimationFrame(first); window.removeEventListener("keydown", keys); stack.splice(stack.indexOf(me), 1); if (!stack.length) { undo?.(); undo = null; } if (before?.isConnected) before.focus({ preventScroll: true }); };
  }, [open]);
  return box;
}
