"use client";
import type { WelcomePlan } from "@sampbidx/core";
import type { Portal } from "./routing";

/** Set by the sign-in pages, read once by the next page. */
export const GREET_FLAG = "sbx-greet";
const HOUR = 3600_000, FRESH = 10 * 60_000;

/** What this browser remembers, one entry per portal: when the application was last open, whether the welcome is on, and the last words. */
interface Memory { who: string; at: number; on: boolean; pause: number; recent: string[] }
const key = (p: Portal) => `sbx-welcome-${p}`;
const read = (p: Portal): Memory | null => { try { const m = JSON.parse(localStorage.getItem(key(p)) ?? "null") as Memory | null; return m && typeof m.at === "number" ? { ...m, recent: Array.isArray(m.recent) ? m.recent : [] } : null; } catch { return null; } };
const write = (p: Portal, m: Memory) => { try { localStorage.setItem(key(p), JSON.stringify(m)); } catch { /* private window */ } };

export type Occasion = "login" | "open" | null;
/**
 * Whether a welcome is due, decided before anything is loaded: after signing in, or when the application is opened again
 * after a break. A refresh, another page, a second tab or coming back within the break never play it again.
 */
export function occasion(p: Portal): Occasion {
  try {
    const f = sessionStorage.getItem(GREET_FLAG);
    if (f) { sessionStorage.removeItem(GREET_FLAG); if (Date.now() - Number(f) < FRESH) return "login"; }
  } catch { return null; }
  const m = read(p); if (!m) return "open";
  return m.on && m.pause > 0 && Date.now() - m.at >= m.pause * HOUR ? "open" : null;
}
export function flagWelcome(plan: WelcomePlan | undefined) { try { if (plan?.on) sessionStorage.setItem(GREET_FLAG, String(Date.now())); else sessionStorage.removeItem(GREET_FLAG); } catch { /* private window */ } }

/** The words of the last times. Another person on the same device starts afresh. */
export const recentWords = (p: Portal, who: string) => { const m = read(p); return m?.who === who ? m.recent : []; };
/** Notes that the application is open now. */
export function stillHere(p: Portal, who: string, plan: WelcomePlan, recent?: string[]) {
  const m = read(p); write(p, { who, at: Date.now(), on: plan.on, pause: plan.pauseHours, recent: recent ?? (m?.who === who ? m.recent : []) });
}
