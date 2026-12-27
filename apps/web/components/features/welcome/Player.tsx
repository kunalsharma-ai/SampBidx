"use client";
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { ArrowRight, CalendarDays, Clock, SkipForward } from "lucide-react";
import { nameParts, pickWelcome, WELCOME_READ, welcomeTiming, type WelcomePlan } from "@sampbidx/core";
import { RoleScene } from "@/components/roles";
import { FestivalArtwork } from "@/components/studio/Art";
import { Avatar } from "@/components/ui/Avatar";
import type { LookEvent } from "@/lib/look";
import type { Level } from "@/lib/types";
import { Panel, SCENES } from "./Scenes";

export interface Guest { /** First name for the greeting, null when none is known */ first: string | null; name: string; photo: string | null; role: string; place: string | null }
interface Words { headline: string; message: string }
const media = (id: string) => `/api/auth/welcome/media/${id}`;
const LEAVE = 720;

/** The official animated logo. The number in the address starts its own animation from the beginning each time. */
function WelcomeLogo({ dark, plan, moving, run }: { dark: boolean; plan?: WelcomePlan; moving: boolean; run: number }) {
  const own = plan ? (dark ? plan.media.logoDark : plan.media.logoLight) : null;
  // eslint-disable-next-line @next/next/no-img-element
  if (own) return <img src={media(own)} alt="SampBidx" draggable={false} />;
  // The animated logo repeats itself. Once it has moved to the top, the still one takes its place.
  // eslint-disable-next-line @next/next/no-img-element
  const file = (moving: boolean) => <img src={`/brand/sampbidx-logo-${dark ? "dark" : "light"}${moving ? `-animated.svg?welcome=${run}` : ".svg"}`} alt={moving ? "" : "SampBidx"} data-moving={moving || undefined} draggable={false} />;
  return <>{file(false)}{moving && file(true)}</>;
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

  const stages = useMemo(() => (plan?.stages ?? []).filter((s) => SCENES[s.key]), [plan]), n = short || calm ? 0 : stages.length;
  const time = useMemo(() => welcomeTiming({ seconds: plan?.seconds ?? 8, mode: plan?.mode ?? "full" }, n, !!short), [plan, n, short]);
  /** -1 the logo, 0 to n-1 the steps, n the greeting */
  const [act, setAct] = useState(-1), [leaving, setLeaving] = useState(false), ended = useRef(false), end = useRef(onEnd); end.current = onEnd;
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
  const scene = !plan || at < 0 ? "logo" : at < n ? "story" : "greet", ink = dark || !!event;
  const lang = typeof document === "undefined" ? "en" : document.documentElement.lang || "en", d = now.current;
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone.replace("Calcutta", "Kolkata").replace("Saigon", "Ho_Chi_Minh").replace("Katmandu", "Kathmandu").split("/").pop()?.replace(/_/g, " ");
  const head = words ? nameParts(words.headline, guest?.first ?? null) : null, lead = head ? /^(.*?)(\s*)$/.exec(head.before)! : null;
  const sparks = useMemo(() => Array.from({ length: 26 }, (_, i) => ({ left: `${(i * 37 + 11) % 100}%`, top: `${(i * 53 + 17) % 100}%`, ["--dx" as string]: `${((i % 7) - 3) * 14}px`, ["--sz" as string]: `${2 + (i % 4)}px`, animationDelay: `${-(i % 9) * 0.7}s`, animationDuration: `${6 + (i % 5)}s` }) as CSSProperties), []);
  const step = Math.min(Math.max(at, 0), Math.max(n - 1, 0));

  return (
    <div ref={box} tabIndex={-1} role="dialog" aria-modal="true" aria-label="Welcome to SampBidx" className={`greet-root wx${event ? " wx-fest" : ""}`} data-scene={scene} data-leaving={leaving || undefined} data-way={plan?.transition ?? "cinematic"} data-calm={calm || undefined}
      data-flat={!on("depth") || undefined} data-ink={ink ? "light" : "dark"} data-rail={(n > 0 && on("rail")) || undefined} data-tint={level}
      style={{ ["--total" as string]: `${calm ? 4 : time.total}s`, ["--logo" as string]: `${time.logo}s` }}>
      <div className="wx-sky" aria-hidden>
        {plan?.media.background && <span className="wx-photo" style={{ backgroundImage: `url(${media(plan.media.background)})` }} />}
        {event && <span className="fest-pattern" />}
        {on("lighting") && <><span className="wx-orb wx-orb-1" /><span className="wx-orb wx-orb-2" /><span className="wx-orb wx-orb-3" /></>}
        {on("depth") && <span className="wx-floor" />}
        {on("particles") && !calm && sparks.map((s, i) => <span key={i} className="wx-spark" style={s} />)}
      </div>

      {on("reveal") && !calm && <div className="wx-rings" aria-hidden><i /><i /><i /><b /></div>}
      <div className="wx-logo"><WelcomeLogo dark={ink} plan={plan} moving={!calm} run={run} /></div>
      {plan?.tagline && !calm && <p className="wx-tagline" aria-hidden={scene !== "logo"}>{plan.tagline}</p>}

      {n > 0 && scene !== "greet" && (
        <div className="wx-story" aria-hidden={scene !== "story"}>
          {plan?.lead && <p className="wx-lead">{plan.lead}</p>}
          <div className="wx-corridor" aria-hidden>
            {scene === "story" && stages.map((s, i) => { const far = Math.max(-3, Math.min(3, i - at)); return Math.abs(i - at) > 3 ? null : <div key={s.key} className="wx-panel" data-far={Math.abs(far)} style={{ ["--d" as string]: far, ["--a" as string]: Math.abs(far), zIndex: 10 - Math.abs(far) }}><Panel step={s.key} state={far > 0 ? "next" : far === 0 ? "on" : "done"} objects={on("objects")} /></div>; })}
          </div>
          <div className="wx-caption">{scene === "story" && <div key={at}><h2>{stages[step].title}</h2>{time.step >= WELCOME_READ && <p>{stages[step].text}</p>}</div>}</div>
        </div>
      )}

      {scene === "greet" && plan && (
        <div className="wx-greet" data-picture={on("objects") || !!event || undefined}>
          <div className="wx-hello">
            {guest && (on("photo") || on("role")) && <div className="wx-who wx-in" style={{ animationDelay: "0.05s" }}>
              {on("photo") && <span className="wx-face"><Avatar name={guest.name} photo={guest.photo} size={64} hideStatus /></span>}
              {on("role") && <span className="min-w-0"><b>{guest.role}</b>{guest.place && <span data-no-translate>{guest.place}</span>}</span>}
            </div>}
            {event && <p className="wx-event wx-in" style={{ animationDelay: "0.1s" }}>{event.look.greeting}</p>}
            <h1>{head && <>{lead![1] && <span className="wx-up"><span style={{ animationDelay: "0.12s" }}>{lead![1]}</span></span>}{head.name ? <><span aria-hidden={false}>{lead![2]}</span><span className="wx-up"><span style={{ animationDelay: "0.26s" }}><span data-no-translate className="wx-name">{head.name}</span><span>{head.after}</span></span></span></> : <span>{head.after}</span>}</>}</h1>
            {words?.message && <p className="wx-message wx-in" style={{ animationDelay: "0.42s" }}>{words.message}</p>}
            <div className="wx-foot wx-in" style={{ animationDelay: "0.56s" }}>
              <button type="button" onClick={leave} className="wx-go">Open my workspace<ArrowRight aria-hidden className="size-5 rtl:rotate-180" /></button>
              {on("date") && <p className="wx-date"><span><CalendarDays aria-hidden />{d.toLocaleDateString(lang, { weekday: "long", day: "numeric", month: "long" })}</span><span><Clock aria-hidden />{d.toLocaleTimeString(lang, { hour: "2-digit", minute: "2-digit" })}{zone ? ` · ${zone}` : ""}</span></p>}
            </div>
          </div>
          {(on("objects") || event) && <div className="wx-picture" aria-hidden>{event ? <FestivalArtwork art={event.look.art} colors={event.look.colors} className="size-full" /> : <RoleScene role={level} still />}</div>}
        </div>
      )}

      {n > 0 && on("rail") && <ol className="wx-rail" aria-hidden style={{ ["--n" as string]: n, ["--p" as string]: n > 1 ? (scene === "greet" ? 1 : step / (n - 1)) : 1 }}>{stages.map((s, i) => { const I = SCENES[s.key].icon; return <li key={s.key} data-s={scene === "greet" || i < at ? "done" : i === at ? "on" : "next"}><span><I /></span><em>{s.title}</em></li>; })}</ol>}

      <button type="button" onClick={leave} className="wx-skip"><svg viewBox="0 0 36 36" aria-hidden><circle cx="18" cy="18" r="16" /><circle className="wx-count" pathLength={1} cx="18" cy="18" r="16" /></svg><SkipForward aria-hidden className="wx-skip-ic rtl:rotate-180" /><span>Skip</span></button>
      <p className="sr-only" aria-live="polite">{scene === "greet" && words ? `${head!.before}${head!.name}${head!.after} ${words.message}` : ""}</p>
    </div>
  );
}
