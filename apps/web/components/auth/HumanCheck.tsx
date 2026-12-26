"use client";
import { useEffect, useRef, useState } from "react";
import { Alert } from "./forms";

export interface Captcha { provider: string; siteKey: string }
interface Widget { render: (el: HTMLElement, o: Record<string, unknown>) => unknown }
const SCRIPT: Record<string, string> = { turnstile: "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit", hcaptcha: "https://js.hcaptcha.com/1/api.js?render=explicit" };

/** Shown only when the server has a human check configured. The answer is checked on the server. */
export function HumanCheck({ provider, siteKey, onAnswer }: Captcha & { onAnswer: (a: string | undefined) => void }) {
  const box = useRef<HTMLDivElement>(null); const answer = useRef(onAnswer); answer.current = onAnswer; const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!SCRIPT[provider]) return;
    let on = true, drawn = false; const widget = () => (window as unknown as Record<string, Widget | undefined>)[provider];
    const draw = () => { const w = widget(); if (!on || drawn || !w?.render || !box.current) return; drawn = true; clearInterval(t); w.render(box.current, { sitekey: siteKey, callback: (a: string) => answer.current(a), "expired-callback": () => answer.current(undefined) }); };
    if (!document.querySelector(`script[src="${SCRIPT[provider]}"]`)) { const s = document.createElement("script"); s.src = SCRIPT[provider]; s.async = true; s.onerror = () => on && setFailed(true); document.head.appendChild(s); }
    const t = setInterval(draw, 150); draw();
    return () => { on = false; clearInterval(t); };
  }, [provider, siteKey]);
  return failed ? <Alert>The human check could not be loaded. Check your connection or your ad blocker, then reload the page.</Alert> : <div ref={box} className="min-h-[65px]" />;
}
