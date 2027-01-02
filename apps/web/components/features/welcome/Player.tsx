"use client";
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { ArrowRight, CalendarDays, Clock, X } from "lucide-react";
import { nameParts, pickWelcome, welcomeTiming, type WelcomePlan } from "@sampbidx/core";
import { FestivalArtwork } from "@/components/studio/Art";
import { Avatar } from "@/components/ui/Avatar";
import type { LookEvent } from "@/lib/look";
import type { Level } from "@/lib/types";

export interface Guest { /** First name for the greeting, null when none is known */ first: string | null; name: string; photo: string | null; role: string; place: string | null }
interface Words { headline: string; message: string; recent: string[] }
const media = (id: string) => `/api/auth/welcome/media/${id}`;
const LEAVE = 620;

/** The official logo, for light or dark ground. */
function WelcomeLogo({ dark, plan }: { dark: boolean; plan?: WelcomePlan }) {
  const own = plan ? (dark ? plan.media.logoDark : plan.media.logoLight) : null;
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={own ? media(own) : `/brand/sampbidx-logo-${dark ? "dark" : "light"}.svg`} alt="SampBidx" draggable={false} />;
}
/** The film takes two seconds: the screens come apart, and its last picture, a quiet room of tiles, stays behind the greeting. */
function Opening({ still, onFree }: { still: boolean; /** The middle is clear, the logo may come */ onFree: () => void }) {
  const ref = useRef<HTMLVideoElement>(null), [late, setLate] = useState(false), free = useRef(onFree); free.current = onFree;
  useEffect(() => {
    const v = ref.current; if (!v || still) return; v.playbackRate = 1.15; void v.play().catch(() => undefined);
    // A film that is not far enough by then (slow line or device) gives way to its last picture
    const t0 = performance.now(), t = setInterval(() => { if (v.currentTime >= 1.05) { clearInterval(t); free.current(); } else if (performance.now() - t0 > 1400) { clearInterval(t); setLate(true); free.current(); } }, 40);
    return () => clearInterval(t);
  }, [still]);
  // eslint-disable-next-line @next/next/no-img-element
  return still || late ? <img src="/site/film/welcome-end.webp" alt="" className="wx-film" /> : <video ref={ref} className="wx-film" src="/site/film/welcome.mp4" poster="/site/film/welcome-start.webp" muted playsInline preload="auto" tabIndex={-1} />;
}

/**
 * Plays one welcome over the page. The workspace below loads as usual and is never waited for; a click on Skip, Escape
 * or the button at the end opens it at once. Until the plan is known only the logo is shown.
 */
export function WelcomePlayer({ plan: given, guest, level, dark, event, short, calm, hour, recent, run = 1, onWords, onEnd }: {
  plan?: WelcomePlan; guest: Guest | null; level: Level; dark: boolean; event?: LookEvent | null; short?: boolean; calm: boolean; /** Another hour than now, for the preview */ hour?: number; recent?: string[]; run?: number; onWords?: (recent: string[]) => void; onEnd: () => void;
}) {
  // What was given first is played to the end, also when the page asks the server again meanwhile.
  const [plan, setPlan] = useState(given), [words, setWords] = useState<Words | null>(null), now = useRef(new Date());
  useEffect(() => { if (!plan && given) setPlan(given); }, [given, plan]);
  useEffect(() => { if (!plan || words) return; const w = pickWelcome(plan, hour ?? now.current.getHours(), recent); setWords(w); onWords?.(w.recent); }, [plan]); // eslint-disable-line react-hooks/exhaustive-deps

  const stages = useMemo(() => (plan?.stages ?? []), [plan]), n = short || calm ? 0 : stages.length;
  const time = useMemo(() => welcomeTiming({ seconds: plan?.seconds ?? 5, mode: plan?.mode ?? "full" }, n, !!short), [plan, n, short]);
  /** -1 the logo, 0 to n-1 the steps, n the greeting */
  const [act, setAct] = useState(-1), [leaving, setLeaving] = useState(false), [free, setFree] = useState(false), ended = useRef(false), end = useRef(onEnd); end.current = onEnd;
  const leave = useCallback(() => { if (ended.current) return; ended.current = true; setLeaving(true); setTimeout(() => end.current(), calm ? 0 : LEAVE); }, [calm]);
  const at = calm && plan ? n : act, started = useRef(0);
  useEffect(() => { started.current = performance.now(); }, []);
  useEffect(() => {
    if (!plan || leaving) return;
    const wait = at < 0 ? Math.max(time.logo * 1000 - (performance.now() - started.current), 250) : at < n ? time.step * 1000 : calm ? 4000 : time.greet * 1000;
    const t = setTimeout(() => (at < n ? setAct(at + 1) : leave()), wait); return () => clearTimeout(t);
  }, [plan, at, n, time, calm, leaving, leave]);

  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null; box.current?.focus({ preventScroll: true });
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") { e.stopPropagation(); leave(); return; }
      // The keyboard stays inside while the welcome covers the page
      if (e.key === "Tab" && box.current) { const f = [...box.current.querySelectorAll<HTMLElement>("button")]; if (!f.length) return; e.preventDefault(); const i = f.indexOf(document.activeElement as HTMLElement); f[i < 0 ? (e.shiftKey ? f.length - 1 : 0) : (i + (e.shiftKey ? -1 : 1) + f.length) % f.length].focus(); }
    };
    document.addEventListener("keydown", key, true);
    return () => { document.removeEventListener("keydown", key, true); if (before?.isConnected) before.focus({ preventScroll: true }); };
  }, [leave]);

  const on = (k: keyof WelcomePlan["elements"]) => plan?.elements[k] !== false;
  const scene = !plan || at < 0 ? "logo" : at < n ? "story" : "greet", film = on("film") && !!plan && !plan.media.background && !event, ink = dark || !!event || film, /** Two arrangements take turns */ side = (words?.recent.length ?? 0) % 2 ? "left" : "low";
  const lang = typeof document === "undefined" ? "en" : document.documentElement.lang || "en", d = now.current;
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone.replace("Calcutta", "Kolkata").replace("Saigon", "Ho_Chi_Minh").replace("Katmandu", "Kathmandu").split("/").pop()?.replace(/_/g, " ");
  const head = words ? nameParts(words.headline, guest?.first ?? null) : null, lead = head ? /^(.*?)(\s*)$/.exec(head.before)! : null;
  const step = Math.min(Math.max(at, 0), Math.max(n - 1, 0));

  return (
    <div ref={box} tabIndex={-1} role="dialog" aria-modal="true" aria-label="Welcome to SampBidx" className={`greet-root wx${event ? " wx-fest" : ""}`} data-scene={scene} data-free={free || undefined} data-leaving={leaving || undefined} data-way={plan?.transition ?? "cinematic"} data-calm={calm || undefined}
      data-ink={ink ? "light" : "dark"} data-side={side} data-short={short || undefined} data-tint={level} style={{ ["--total" as string]: `${calm ? 4 : time.total}s`, ["--logo" as string]: `${time.logo}s` }}>
      <div className="wx-sky" aria-hidden>
        {plan?.media.background ? <span className="wx-photo" style={{ backgroundImage: `url(${media(plan.media.background)})` }} /> : film && <Opening key={run} still={calm || !!short} onFree={() => setFree(true)} />}
        {event && <><span className="fest-pattern" /><FestivalArtwork art={event.look.art} colors={event.look.colors} className="wx-art" /></>}
        <span className="wx-veil" />
      </div>

      <div className="wx-open" aria-hidden={scene === "greet"}>
        <div className="wx-logo" data-reveal={(on("reveal") && !calm) || undefined}><WelcomeLogo dark plan={plan} /></div>
        {scene === "story" ? <p className="wx-line" key={step}>{stages[step].title}</p> : plan?.tagline && <p className="wx-line">{plan.tagline}</p>}
      </div>

      {scene === "greet" && plan && (
        <div className="wx-greet">
          <div className="wx-mark"><WelcomeLogo dark={ink} plan={plan} /></div>
          <div className="wx-hello">
            {guest && (on("photo") || on("role")) && <div className="wx-who wx-in">
              {on("photo") && <span className="wx-face"><Avatar name={guest.name} photo={guest.photo} size={44} hideStatus /></span>}
              {on("role") && <span className="min-w-0"><b>{guest.role}</b>{guest.place && <span data-no-translate>{guest.place}</span>}</span>}
            </div>}
            {event && <p className="wx-event wx-in">{event.look.greeting}</p>}
            <h1>{head && <>{lead![1] && <span className="wx-up"><span>{lead![1]}</span></span>}{head.name ? <><span>{lead![2]}</span><span className="wx-up"><span style={{ animationDelay: "0.1s" }}><span data-no-translate>{head.name}</span><span>{head.after}</span></span></span></> : <span>{head.after}</span>}</>}</h1>
            {words?.message && <p className="wx-message wx-in" style={{ animationDelay: "0.25s" }}>{words.message}</p>}
            <div className="wx-foot wx-in" style={{ animationDelay: "0.35s" }}>
              <button type="button" onClick={leave} className="wx-go">Open my workspace<ArrowRight aria-hidden className="size-5 rtl:rotate-180" /></button>
              {on("date") && <p className="wx-date"><span><CalendarDays aria-hidden />{d.toLocaleDateString(lang, { weekday: "long", day: "numeric", month: "long" })}</span><span><Clock aria-hidden />{d.toLocaleTimeString(lang, { hour: "2-digit", minute: "2-digit" })}{zone ? ` · ${zone}` : ""}</span></p>}
            </div>
          </div>
        </div>
      )}

      <button type="button" onClick={leave} className="wx-skip"><span>Skip</span><X aria-hidden /></button>
      <span className="wx-time" aria-hidden />
      <p className="sr-only" aria-live="polite">{scene === "greet" && words ? `${head!.before}${head!.name}${head!.after} ${words.message}` : ""}</p>
    </div>
  );
}
