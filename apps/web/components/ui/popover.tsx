"use client";
import { ReactNode, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { cx } from "@/lib/format";

/** Opens below its button, above everything else, so tables and dialogs never cut it off. */
export function usePopover<A extends HTMLElement = HTMLDivElement>(open: boolean, close: () => void, minWidth = 256) {
  const anchor = useRef<A>(null); const pop = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ host: Element; style: React.CSSProperties } | null>(null);
  useEffect(() => {
    if (!open) return;
    const place = () => {
      const r = anchor.current?.getBoundingClientRect(); if (!r) return;
      const w = Math.min(Math.max(r.width, minWidth), window.innerWidth - 16); const below = window.innerHeight - r.bottom; const up = below < 300 && r.top > below;
      setPos({ host: anchor.current?.closest(".ws, .ws-public") ?? document.body, style: { position: "fixed", zIndex: 70, width: w, left: Math.max(8, Math.min(r.left, window.innerWidth - w - 8)), transformOrigin: up ? "bottom" : "top", ...(up ? { bottom: window.innerHeight - r.top + 4 } : { top: r.bottom + 4 }) } });
    };
    place();
    const away = (e: MouseEvent) => {
      const t = e.target as Element; if (anchor.current?.contains(t) || pop.current?.contains(t)) return;
      // A list opened from inside this popover is drawn after it; choosing there must not close this one.
      const other = t.closest?.("[data-popover]"); if (other && pop.current && pop.current.compareDocumentPosition(other) & Node.DOCUMENT_POSITION_FOLLOWING) return;
      close();
    };
    document.addEventListener("mousedown", away); window.addEventListener("scroll", place, true); window.addEventListener("resize", place);
    return () => { document.removeEventListener("mousedown", away); window.removeEventListener("scroll", place, true); window.removeEventListener("resize", place); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
  const show = (body: ReactNode, className?: string) => (open && pos ? createPortal(<div ref={pop} data-popover style={pos.style} className={cx("card pop-in rounded-2xl! bg-(--surface-solid)! shadow-2xl", className)}>{body}</div>, pos.host) : null);
  return { anchor, show };
}
