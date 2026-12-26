"use client";
import { greetingFirstName, greetingWord } from "@sampbidx/core";
import { useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { CalendarDays, Clock, Crown, LayoutDashboard, Sparkles, Users, X, Zap } from "lucide-react";
import { Logo } from "@/components/brand/Logo";
import { GREET_FLAG } from "@/components/auth/forms";
import { RoleScene } from "@/components/roles";
import { FestivalArtwork } from "@/components/studio/Art";
import type { LookEvent } from "@/lib/look";
import type { Level, Me } from "@/lib/types";

export { greetingWord } from "@sampbidx/core";

export function firstName(me: Pick<Me, "name" | "email"> | undefined | null): string | null {
  return greetingFirstName(me);
}

const ICON: Record<Level, React.ReactNode> = { console: <Zap className="size-5" />, super: <Crown className="size-5" />, admin: <Users className="size-5" />, member: <LayoutDashboard className="size-5" /> };
/** How the picture of the role comes in */
const ENTER: Record<Level, { opacity: number; x?: number; y?: number; scale?: number; rotate?: number }> = { console: { opacity: 0, scale: 0.6 }, super: { opacity: 0, y: 70 }, admin: { opacity: 0, x: -110 }, member: { opacity: 0, scale: 0.7, rotate: -7 } };
const PLACE: Record<Level, string> = { console: "Console Admin", super: "Super Admin", admin: "Admin", member: "Member" };

/**
 * Full-screen welcome shown once after each successful sign-in (never on ordinary navigation).
 * The sign-in pages set a one-time flag; this reads and clears it on mount, so re-renders and
 * page changes cannot show it twice. It uses the device's local time and time zone.
 */
export function WelcomeGreeting({ me, level, dark, event }: { me: Me | undefined; level: Level; dark: boolean; event?: LookEvent | null }) {
  const [due, setDue] = useState(false);
  const [open, setOpen] = useState(false);
  const reduce = useReducedMotion();
  const now = useRef(new Date());
  useEffect(() => {
    const f = sessionStorage.getItem(GREET_FLAG);
    if (!f) return;
    sessionStorage.removeItem(GREET_FLAG);
    if (Date.now() - Number(f) > 10 * 60_000) return; // stale flag from an abandoned sign-in
    sessionStorage.setItem("sbx-intro", "1"); // the greeting replaces the short logo intro
    setDue(true);
  }, []);
  useEffect(() => {
    if (!due || !me || me.stage !== "FULL") return;
    if ((me.greeting && !me.greeting.enabled) || me.look?.effects.welcome.on === false) { setDue(false); return; }
    now.current = new Date();
    setOpen(true);
    setDue(false);
  }, [due, me]);
  const seconds = me?.greeting?.durationSeconds ?? 4;
  useEffect(() => {
    if (!open) return;
    const t = setTimeout(() => setOpen(false), seconds * 1000);
    const k = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("keydown", k);
    return () => { clearTimeout(t); document.removeEventListener("keydown", k); };
  }, [open, seconds]);

  const name = firstName(me);
  const d = now.current;
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone.replace("Calcutta", "Kolkata").replace("Saigon", "Ho_Chi_Minh").replace("Katmandu", "Kathmandu");
  const lang = typeof document !== "undefined" ? document.documentElement.lang || "en" : "en";
  const dateText = d.toLocaleDateString(lang, { weekday: "long", day: "numeric", month: "long", year: "numeric" });
  const timeText = d.toLocaleTimeString(lang, { hour: "2-digit", minute: "2-digit" });
  const hello = greetingWord(d.getHours());
  const headline = name ? `${hello}, ${name}!` : `${hello}!`;
  const where = level === "console" ? "SampBidX platform" : level === "super" ? me?.tenant?.name ?? PLACE.super : me?.team ? `${me.team.name} · ${me?.tenant?.name ?? ""}`.replace(/ · $/, "") : me?.tenant?.name ?? PLACE[level];
  const message = me?.greeting?.message ?? "";
  const confetti = useMemo(() => Array.from({ length: 26 }, (_, i) => ({ left: `${(i * 37) % 100}%`, delay: `${(i % 7) * 0.12}s`, dur: `${2.2 + (i % 5) * 0.35}s`, dx: `${((i % 9) - 4) * 18}px`, c: (event?.look.colors ?? ["var(--accent)", "var(--accent-2)", "var(--accent-3)"])[i % 3] })), [event]);

  return (
    <AnimatePresence>
      {open && (
        <motion.div key="greet" role="dialog" aria-modal="true" aria-label={headline} className="greet-root fixed inset-0 z-[95] grid place-items-center overflow-hidden px-4"
          initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0, transition: { duration: 0.45 } }} onClick={() => setOpen(false)}
          data-greet={event?.key ?? undefined} style={{ background: event ? "linear-gradient(118deg, var(--fest-s1), var(--fest-s2))" : `radial-gradient(900px 600px at 50% 40%, color-mix(in srgb, var(--accent) ${dark ? 22 : 16}%, transparent), transparent 70%), color-mix(in srgb, var(--bg) 94%, transparent)`, backdropFilter: "blur(10px)" }}>
          {!reduce && confetti.map((c, i) => <span key={i} className="confetti" style={{ left: c.left, background: c.c, animationDelay: c.delay, animationDuration: c.dur, ["--dx" as string]: c.dx }} />)}
          {!reduce && [0, 1, 2].map((i) => (
            <motion.span key={i} className="pointer-events-none absolute rounded-full" style={{ width: 280 + i * 160, height: 280 + i * 160, border: "1px solid color-mix(in srgb, var(--accent) 30%, transparent)" }}
              initial={{ scale: 0.6, opacity: 0 }} animate={{ scale: 1, opacity: [0, 0.8, 0.2] }} transition={{ duration: 1.6, delay: 0.1 + i * 0.15 }} />
          ))}
          {event && <div className="fest-pattern" aria-hidden />}
          <motion.div className={`relative w-full max-w-xl text-center${event ? " greet-fest text-white" : ""}`} initial={{ y: 24, scale: 0.96 }} animate={{ y: 0, scale: 1 }} transition={{ type: "spring", stiffness: 130, damping: 16 }} onClick={(e) => e.stopPropagation()}>
            <button type="button" onClick={() => setOpen(false)} aria-label="Close welcome" className="absolute -top-2 end-0 grid size-9 place-items-center rounded-full border bg-(--surface-solid) muted transition hover:text-(--text)"><X className="size-4" /></button>
            <motion.div initial={{ opacity: 0, scale: 0.7, filter: "blur(8px)" }} animate={{ opacity: 1, scale: 1, filter: "blur(0px)" }} transition={{ duration: 0.6 }} className="mx-auto mb-6 w-fit">
              <Logo dark={dark || !!event} animated height={54} />
            </motion.div>
            {event && <div className="mb-3"><FestivalArtwork art={event.look.art} colors={event.look.colors} className="mx-auto h-36 w-44" /><p className="text-xl font-extrabold">{event.look.greeting}</p></div>}
            {!event && <motion.div initial={reduce ? false : ENTER[level]} animate={{ opacity: 1, x: 0, y: 0, scale: 1, rotate: 0 }} transition={{ type: "spring", stiffness: 90, damping: 15, delay: 0.15 }} className="mx-auto mb-3 aspect-[56/45] h-[clamp(120px,27vh,250px)]"><RoleScene role={level} still /></motion.div>}
            <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.25 }} className="mx-auto mb-4 inline-flex items-center gap-2 rounded-full border px-3 py-1 text-xs font-bold uppercase tracking-wider" style={{ color: "var(--accent)", background: "color-mix(in srgb, var(--surface-solid) 70%, transparent)" }}>
              {ICON[level]}{PLACE[level]}
            </motion.div>
            <h1 className="text-4xl font-black leading-tight tracking-tight sm:text-5xl">
              <span className="greet-word" style={{ animationDelay: "0.35s" }}>{hello}</span>
              {name ? <><span className="greet-word" style={{ animationDelay: "0.47s" }} aria-hidden>,&nbsp;</span><span className="greet-word" data-no-translate style={{ animationDelay: "0.59s" }}><span className="greet-glow">{name}</span>!</span></> : <span className="greet-word" style={{ animationDelay: "0.47s" }} aria-hidden>!</span>}
            </h1>
            {message && <motion.p initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.75 }} className="mx-auto mt-4 max-w-md text-base muted sm:text-lg">{message}</motion.p>}
            <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.95 }} className="mt-6 flex flex-wrap items-center justify-center gap-2 text-xs font-semibold">
              <span className="inline-flex items-center gap-1.5 rounded-full border bg-(--surface-solid) px-3 py-1.5"><CalendarDays className="size-3.5 text-(--accent)" />{dateText}</span>
              <span className="inline-flex items-center gap-1.5 rounded-full border bg-(--surface-solid) px-3 py-1.5" title={tz}><Clock className="size-3.5 text-(--accent)" />{timeText} · {tz.split("/").pop()?.replace(/_/g, " ")}</span>
              <span className="inline-flex items-center gap-1.5 rounded-full border bg-(--surface-solid) px-3 py-1.5"><Sparkles className="size-3.5 text-(--accent)" />{where}</span>
            </motion.div>
            <div className="mx-auto mt-8 h-1 w-48 overflow-hidden rounded-full" style={{ background: "var(--border)" }}>
              <motion.div className="h-full rounded-full" style={{ background: "linear-gradient(90deg, var(--accent), var(--accent-2), var(--accent-3))" }} initial={{ width: "0%" }} animate={{ width: "100%" }} transition={{ duration: seconds, ease: "linear" }} />
            </div>
            <button type="button" onClick={() => setOpen(false)} className="mt-4 text-xs font-semibold muted underline-offset-4 hover:underline">Go to my dashboard</button>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
