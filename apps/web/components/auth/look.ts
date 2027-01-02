"use client";
import { useEffect, useState, type CSSProperties } from "react";
import { contrastRatio } from "@sampbidx/core";
import { appearanceVars } from "@/lib/appearance";

/**
 * How the two sign-in portals look. Each has its own default and its own place in the browser's storage,
 * so changing the Console never changes the page of the organisations, and the other way round.
 */
export type Portal = "console" | "app";
type Mode = "light" | "dark";
export interface AuthPalette { key: string; name: string; c: [string, string, string, string]; /** The theme of the application that comes closest */ theme: string }

export const AUTH_PALETTES: AuthPalette[] = [
  { key: "ink", name: "Ink and Ember", c: ["#1b2747", "#c2410c", "#f97316", "#fbbf24"], theme: "signature" },
  { key: "royal", name: "Royal Blue", c: ["#2459e0", "#2f9bff", "#7fb2ff", "#22d3ee"], theme: "royalblue" },
  { key: "electric", name: "Electric Blue", c: ["#0b6bff", "#00c2ff", "#6d5cff", "#38f0d0"], theme: "ocean" },
  { key: "navycyan", name: "Navy and Cyan", c: ["#155e9c", "#17c3e0", "#3b82f6", "#7dd3fc"], theme: "cyan" },
  { key: "spectrum", name: "Bidding world", c: ["#2f54eb", "#8b3dff", "#06b6d4", "#10b981"], theme: "aurora" },
  { key: "violet", name: "Purple and Indigo", c: ["#6d28d9", "#4f46e5", "#c084fc", "#f472b6"], theme: "violet" },
  { key: "teal", name: "Teal and Emerald", c: ["#0f766e", "#10b981", "#22d3ee", "#a3e635"], theme: "teal" },
  { key: "ocean", name: "Deep Ocean", c: ["#1e40af", "#0891b2", "#14b8a6", "#60a5fa"], theme: "oceanic" },
  { key: "orchid", name: "Orchid", c: ["#a21caf", "#7c3aed", "#f472b6", "#38bdf8"], theme: "candy" },
  { key: "rose", name: "Rose and Violet", c: ["#be185d", "#7c3aed", "#fb7185", "#fbbf24"], theme: "rose" },
  { key: "sunrise", name: "Sunrise", c: ["#c2410c", "#e11d48", "#f59e0b", "#a855f7"], theme: "sunrise" },
  { key: "brand", name: "SampBidx colours", c: ["#c2410c", "#e11d48", "#fbbf24", "#6366f1"], theme: "signature" },
  { key: "steel", name: "Steel", c: ["#475569", "#64748b", "#94a3b8", "#38bdf8"], theme: "graphite" },
];

export const CHOICES = {
  background: [["scene", "Scene"], ["aurora", "Flowing colours"], ["particles", "Particles"], ["plain", "Plain"]],
  gradient: [["soft", "Soft"], ["vivid", "Vivid"]],
  motion: [["full", "Full"], ["calm", "Calm"], ["off", "Off"]],
  side: [["left", "Left"], ["center", "Middle"], ["right", "Right"]],
  panel: [["glass", "Glass"], ["solid", "Solid"]],
} as const;
export const ARTS: Record<Portal, [string, string][]> = {
  console: [["tiles", "SampBidx tiles"], ["core", "Control core"], ["globe", "Network globe"], ["layers", "Platform layers"]],
  app: [["film", "SampBidx film"], ["board", "Bid board"], ["city", "Market city"], ["route", "Bid journey"]],
};

export interface AuthLook { colorMode: "light" | "dark" | "system"; palette: string; background: string; gradient: string; art: string; motion: string; side: string; panel: string }
export const DEFAULT_LOOK: Record<Portal, AuthLook> = {
  console: { colorMode: "system", palette: "royal", background: "scene", gradient: "vivid", art: "tiles", motion: "full", side: "right", panel: "solid" },
  app: { colorMode: "system", palette: "royal", background: "scene", gradient: "vivid", art: "film", motion: "full", side: "left", panel: "solid" },
};
const KEY: Record<Portal, string> = { console: "sbx-auth-look-console", app: "sbx-auth-look-app" };

/** Only known values survive, so an old or damaged entry can never break the page. */
export function cleanLook(p: Portal, raw: unknown): AuthLook {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>, d = DEFAULT_LOOK[p];
  const one = (k: keyof AuthLook, ok: readonly string[]) => (ok.includes(r[k] as string) ? (r[k] as string) : d[k]);
  const from = (k: keyof typeof CHOICES) => one(k, CHOICES[k].map((x) => x[0]));
  return { colorMode: one("colorMode", ["light", "dark", "system"]) as AuthLook["colorMode"], palette: one("palette", AUTH_PALETTES.map((x) => x.key)), art: one("art", ARTS[p].map((x) => x[0])),
    background: from("background"), gradient: from("gradient"), motion: from("motion"), side: from("side"), panel: from("panel") };
}
export function readLook(p: Portal): AuthLook | null { try { const s = localStorage.getItem(KEY[p]); return s ? cleanLook(p, JSON.parse(s)) : null; } catch { return null; } }

export function useAuthLook(p: Portal) {
  const [look, setLook] = useState<AuthLook>(DEFAULT_LOOK[p]);
  useEffect(() => { setLook(readLook(p) ?? DEFAULT_LOOK[p]); }, [p]);
  const set = (n: AuthLook) => { setLook(n); try { localStorage.setItem(KEY[p], JSON.stringify(n)); } catch { /* private window: kept until the page closes */ } };
  return [look, set] as const;
}

const rgb = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const blend = (h: string, to: string, t: number) => { const a = rgb(h), b = rgb(to); return `#${a.map((x, i) => Math.round(x + (b[i] - x) * t).toString(16).padStart(2, "0")).join("")}`; };
/** Moves a colour towards another one until it can be read on the background. */
export function readable(hex: string, on: string, toward: string, min = 4.6): string {
  for (let t = 0; t <= 1; t += 0.05) { const c = blend(hex, toward, t); if (contrastRatio(c, on) >= min) return c; }
  return toward;
}

/** All colours of a portal page, worked out once for a palette and a mode. */
export function lookVars(key: string, mode: Mode): CSSProperties {
  const [a, b, c, d] = (AUTH_PALETTES.find((x) => x.key === key) ?? AUTH_PALETTES[0]).c;
  const dark = mode === "dark";
  return {
    ...appearanceVars({ theme: "custom", colorMode: mode, custom: { primary: a, secondary: b, accent: c } }, mode),
    "--accent": readable(a, dark ? "#141d36" : "#ffffff", dark ? "#ffffff" : "#0b1020", 4.6), "--accent-4": d,
    // White text stands on these three.
    "--deep-1": readable(a, "#ffffff", "#0a1030"), "--deep-2": readable(b, "#ffffff", "#0a1030"), "--deep-3": readable(c, "#ffffff", "#0a1030"),
  } as CSSProperties;
}

/** Runs before the first picture is drawn, so a saved design does not flash in after the default one. */
export function earlyLook(p: Portal): string {
  const all = Object.fromEntries(AUTH_PALETTES.map((x) => [x.key, { light: lookVars(x.key, "light"), dark: lookVars(x.key, "dark") }]));
  return `(function(){try{var e=document.currentScript.parentElement,d=${JSON.stringify(DEFAULT_LOOK[p])},s=JSON.parse(localStorage.getItem(${JSON.stringify(KEY[p])})||"{}"),v=${JSON.stringify(all)},k;for(k in d)if(typeof s[k]==="string")d[k]=s[k];var m=d.colorMode==="light"||d.colorMode==="dark"?d.colorMode:${p === "console" ? '"dark"' : 'matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light"'};e.classList.remove("mode-light","mode-dark");e.classList.add("mode-"+m);var x=(v[d.palette]||v[${JSON.stringify(DEFAULT_LOOK[p].palette)}])[m];for(k in x)e.style.setProperty(k,x[k]);["background","gradient","art","motion","side","panel"].forEach(function(n){e.setAttribute("data-"+n,d[n])})}catch(_){}})()`;
}
