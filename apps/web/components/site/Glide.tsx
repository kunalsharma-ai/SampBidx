"use client";
import { useEffect, useRef } from "react";
import { usePathname, useRouter } from "next/navigation";
import { still } from "./motion";

type Doc = Document & { startViewTransition?: (f: () => Promise<void> | void) => { finished: Promise<void> } };
/** Changes something on the whole page with the same movement as a change of page. */
export const glide = (f: () => void) => { const d = document as Doc; if (!d.startViewTransition || still()) return f(); d.startViewTransition(f); };

/** From page to page: the new page opens like a row of blinds. Browsers that cannot do it change the page as always. */
export function Glide() {
  const path = usePathname(), router = useRouter(), done = useRef<() => void>(() => undefined);
  useEffect(() => { done.current(); }, [path]);
  useEffect(() => {
    const f = (e: MouseEvent) => {
      const a = (e.target as Element).closest?.<HTMLAnchorElement>("a[href]"), d = document as Doc;
      if (!a || !a.closest(".site") || e.defaultPrevented || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || a.target === "_blank" || a.hasAttribute("download") || !d.startViewTransition || still()) return;
      const to = new URL(a.href); if (to.origin !== location.origin || to.pathname === location.pathname || /^\/(login|signup|app|console|api|site)(\/|$)/.test(to.pathname) || /\.\w+$/.test(to.pathname)) return;
      e.preventDefault(); // the link component leaves the change of page to this one
      d.startViewTransition(() => new Promise<void>((ok) => { const t = setTimeout(ok, 1400); done.current = () => { clearTimeout(t); done.current = () => undefined; const at = to.hash ? document.getElementById(to.hash.slice(1)) : null; if (at) at.scrollIntoView({ behavior: "instant" }); else scrollTo({ top: 0, behavior: "instant" }); setTimeout(ok, 30); }; router.push(to.pathname + to.search + to.hash, { scroll: false }); })).finished.catch(() => undefined);
    };
    document.addEventListener("click", f, true); return () => document.removeEventListener("click", f, true);
  }, [router]);
  return null;
}
