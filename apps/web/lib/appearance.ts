"use client";
import { CSSProperties, useEffect, useState } from "react";
import { PALETTES, inkFor, readableOn, type CustomColors } from "@sampbidx/core";
import { dress, lastOrganisation, rememberOrganisation, useLookClock, useLookPreview, type Dress, type Look, type Place } from "./look";
import type { Me } from "./types";

export type Mode = "light" | "dark";
export interface AppearanceInput { theme: string; colorMode: string; custom?: CustomColors }

/** The mode the Console and the application were designed in. Users can flip it. */
export const NATIVE_MODE: Record<string, Mode> = { console: "dark", super: "light", admin: "light", member: "light" };
const MODE_BG: Record<Mode, string> = { light: "#ffffff", dark: "#0d1426" };

export function useSystemDark() {
  const [dark, setDark] = useState(false);
  useEffect(() => {
    const m = window.matchMedia("(prefers-color-scheme: dark)");
    setDark(m.matches);
    const f = (e: MediaQueryListEvent) => setDark(e.matches);
    m.addEventListener("change", f);
    return () => m.removeEventListener("change", f);
  }, []);
  return dark;
}

export function resolveMode(level: string, colorMode: string, systemDark: boolean): Mode {
  if (colorMode === "light" || colorMode === "dark") return colorMode;
  // "System default": follow the device, except the Console keeps its dark identity unless the device is light and the user chose so explicitly.
  return systemDark ? "dark" : level === "console" ? "dark" : "light";
}

/** CSS variables for a palette or a custom theme. Every accent is moved until it can be read as text on the pages, and the second one until the button text can be read on it. */
export function appearanceVars(a: AppearanceInput, mode: Mode): CSSProperties {
  const v: Record<string, string> = {};
  const accents = (one: string, two?: string) => { const a1 = readableOn(one, MODE_BG[mode], 4.8), ink = inkFor(a1); v["--accent"] = a1; v["--accent-ink"] = ink; if (two) v["--accent-2"] = readableOn(two, ink, 3.6); };
  if (a.theme === "custom") {
    const c = a.custom ?? {};
    if (c.primary) { accents(c.primary, c.secondary); v["--ring"] = `${c.primary}59`; }
    else if (c.secondary) v["--accent-2"] = c.secondary;
    if (c.accent) v["--accent-3"] = c.accent;
    if (c.background) { v["--bg"] = c.background; v["--bg-2"] = c.background; }
    if (c.sidebar) { v["--sidebar-bg"] = c.sidebar; v["--sidebar-ink"] = inkFor(c.sidebar); }
    if (c.header) v["--header-bg"] = c.header;
    if (c.button) { v["--button-bg"] = c.button; v["--button-ink"] = inkFor(c.button); }
    if (c.text) { v["--text"] = c.text; v["--muted"] = `color-mix(in srgb, ${c.text} 62%, var(--bg))`; }
    if (c.border) v["--border"] = c.border;
    return v as CSSProperties;
  }
  const p = PALETTES.find((x) => x.key === a.theme);
  if (!p || !p.accent) return {};
  accents(p.accent, p.accent2);
  v["--accent-3"] = readableOn(p.accent3, MODE_BG[mode], 4.5);
  v["--ring"] = `${p.accent}59`;
  return v as CSSProperties;
}

/** Root class and style for a workspace shell. A preview (from the theme menu) wins over saved preferences, and a theme of the design studio over a palette. */
export function useAppearance(me: Me | undefined, level: string, place: Place = "work", again: () => void = () => {}) {
  const systemDark = useSystemDark();
  const [preview, setPreview] = useState<AppearanceInput | null>(null);
  useEffect(() => {
    const f = (e: Event) => setPreview((e as CustomEvent<AppearanceInput | null>).detail);
    window.addEventListener("sbx:preview", f);
    return () => window.removeEventListener("sbx:preview", f);
  }, []);
  const prefs = preview ?? (me?.preferences as AppearanceInput | undefined) ?? { theme: "signature", colorMode: "system" };
  const mode = resolveMode(level, prefs.colorMode, systemDark);
  const lang = me?.preferences?.language ?? "en";
  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === "ar" ? "rtl" : "ltr";
  }, [lang]);
  const tried = useLookPreview(); useLookClock(me?.look, again);
  const d = dress(me?.look, tried, mode, place); const still = me?.preferences?.animation;
  useEffect(() => { document.documentElement.classList.toggle("anim-off", still === "off"); }, [still]);
  // Type sizes are relative to the page, so the size of a theme is set there. It is put back when the page is left.
  const size = d.themed ? d.size : null;
  useEffect(() => { document.documentElement.style.fontSize = size && size !== 16 ? `${(size / 16) * 100}%` : ""; return () => { document.documentElement.style.fontSize = ""; }; }, [size]);
  return { className: `mode-${d.mode}${d.mode !== NATIVE_MODE[level] ? " mode-flipped" : ""}`, style: d.themed ? d.style : { ...appearanceVars(prefs, d.mode), ...d.style }, mode: d.mode, previewing: !!preview, dress: d };
}

/** The look of the organisation on the pages before signing in: the one in the address, else the one last used on this device. */
export function usePublicLook(mode: Mode, slug?: string | null): Dress {
  const [brand, setBrand] = useState<Look | null>(null); const [n, setN] = useState(0);
  useEffect(() => {
    const s = slug ?? lastOrganisation(); if (!s) return; let on = true;
    fetch(`/api/meta/workspace-brand?slug=${encodeURIComponent(s)}`).then((r) => (r.ok ? r.json() : null)).then((b: { look?: Look; notFound?: boolean } | null) => { if (!on || !b) return; setBrand(b.look ?? null); if (slug && !b.notFound) rememberOrganisation(slug); }).catch(() => { /* the plain sign-in page is always there */ });
    return () => { on = false; };
  }, [slug, n]);
  useLookClock(brand, () => setN((x) => x + 1));
  return dress(brand, null, mode, "login");
}

export const startPreview = (a: AppearanceInput | null) => window.dispatchEvent(new CustomEvent("sbx:preview", { detail: a }));
