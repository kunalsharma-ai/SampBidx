"use client";
import { useEffect, useRef, useState } from "react";
import { SiteLink } from "./parts";

/**
 * Where a visit began, and counting visits for those who agreed. Nothing of Google is loaded before a visitor says yes,
 * and nothing at all when the Console has saved no Analytics or Tag Manager number.
 */
const CONSENT = "sbx-site-consent", BEGAN = "sbx-site-began";
type Win = Window & { dataLayer?: unknown[] };
/** For Analytics and Tag Manager. Does nothing unless they are loaded. */
export function track(event: string, more: Record<string, string> = {}) { const w = window as Win; if (w.dataLayer) { w.dataLayer.push({ event, ...more }); gtag("event", event, more); } }
function gtag(..._a: unknown[]) { (window as Win).dataLayer?.push(arguments); } // eslint-disable-line prefer-rest-params
/** The first page of this visit and the website that led to it, for the enquiry form. */
export function began(): { landing: string; source: string } { try { return { landing: "", source: "", ...JSON.parse(sessionStorage.getItem(BEGAN) ?? "{}") }; } catch { return { landing: "", source: "" }; } }

function load(ga: string, gtm: string) {
  const w = window as Win; if (w.dataLayer) return; w.dataLayer = [];
  const add = (src: string) => { const s = document.createElement("script"); s.async = true; s.src = src; document.head.append(s); };
  gtag("consent", "default", { ad_storage: "denied", ad_user_data: "denied", ad_personalization: "denied", analytics_storage: "granted" });
  if (gtm) { w.dataLayer.push({ "gtm.start": Date.now(), event: "gtm.js" }); add(`https://www.googletagmanager.com/gtm.js?id=${gtm}`); }
  if (ga) { gtag("js", new Date()); gtag("config", ga); add(`https://www.googletagmanager.com/gtag/js?id=${ga}`); }
}

export function Measure({ ga, gtm, notice }: { ga: string; gtm: string; notice: string }) {
  const [ask, setAsk] = useState(false), box = useRef<HTMLDivElement>(null), on = !!(ga || gtm);
  useEffect(() => {
    try {
      if (!sessionStorage.getItem(BEGAN)) {
        const q = new URLSearchParams(location.search), from = document.referrer && !document.referrer.startsWith(location.origin) ? new URL(document.referrer).hostname : "", named = [q.get("utm_source"), q.get("utm_medium"), q.get("utm_campaign")].filter(Boolean).join(" / ");
        sessionStorage.setItem(BEGAN, JSON.stringify({ landing: location.pathname.slice(0, 200), source: (named || from).slice(0, 200) }));
      }
    } catch { /* private window */ }
  }, []);
  useEffect(() => {
    if (!on) return; let said: string | null = null; try { said = localStorage.getItem(CONSENT); } catch { /* asks again next time */ }
    if (said === "yes") load(ga, gtm); else if (said !== "no") setAsk(true);
    const again = () => setAsk(true); addEventListener("site-cookies", again); return () => removeEventListener("site-cookies", again);
  }, [on, ga, gtm]);
  // Conversions: who goes on to an account or a demo
  useEffect(() => { const f = (e: MouseEvent) => { const h = (e.target as Element).closest?.("a")?.getAttribute("href") ?? ""; if (h.startsWith("/signup")) track("sign_up_click", { page: location.pathname }); else if (h.startsWith("/book-a-demo")) track("demo_click", { page: location.pathname }); }; document.addEventListener("click", f); return () => document.removeEventListener("click", f); }, []);
  // The buttons in the corner move up by the height of the notice
  useEffect(() => { const s = document.querySelector<HTMLElement>(".site"), e = box.current; if (!ask || !e || !s) return; const o = new ResizeObserver(() => s.style.setProperty("--notice", `${e.offsetHeight + 12}px`)); o.observe(e); return () => { o.disconnect(); s.style.removeProperty("--notice"); }; }, [ask]);
  const say = (yes: boolean) => { const was = (() => { try { const w = localStorage.getItem(CONSENT); localStorage.setItem(CONSENT, yes ? "yes" : "no"); return w; } catch { return null; } })(); setAsk(false); if (yes) load(ga, gtm); else if (was === "yes") location.reload(); };
  if (!ask) return null;
  return <div ref={box} className="s-cookies" role="region" aria-label="Cookie notice"><p>{notice} <SiteLink href="/privacy-policy">Privacy policy</SiteLink></p><div><button type="button" className="s-btn soft" onClick={() => say(false)}>No, thank you</button><button type="button" className="s-btn main" onClick={() => say(true)}>Yes, count it</button></div></div>;
}
export function CookieSettings() { return <button type="button" onClick={() => dispatchEvent(new Event("site-cookies"))}>Cookie settings</button>; }
