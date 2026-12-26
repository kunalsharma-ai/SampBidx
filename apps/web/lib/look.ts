"use client";
import { useEffect, useSyncExternalStore, type CSSProperties } from "react";
import { PARTICLE_EFFECTS, festivalVars, themeLook, type EffectKey, type EffectPlace, type EffectSettings, type FestivalLook, type ThemeSpec } from "@sampbidx/core";
import type { Mode } from "./appearance";

export interface LookEvent { id: string; key: string | null; name: string; look: FestivalLook; effect: string; animation: boolean; day: string; endsAt: string }
/** What the server worked out for this person: the theme, the running event and when to ask again. */
export interface Look {
  theme: { ref: string; name: string; spec: ThemeSpec } | null; themeSource: "SCHEDULE" | "ORG" | "TEAM" | "PERSONAL" | "DEFAULT"; effects: EffectSettings; seasonalEffects: boolean; event: LookEvent | null;
  mode: "ORG" | "WORKSPACE" | "PERSONAL"; mayChoose: boolean; nextChangeAt: string | null;
}
/** A theme or event tried out on the own screen. Nobody else sees it and nothing is saved. */
export interface LookPreview { name: string; ref?: string; spec?: ThemeSpec | null; event?: LookEvent | null; effects?: EffectSettings }

let preview: LookPreview | null = null; const listeners = new Set<() => void>();
export const startLookPreview = (p: LookPreview | null) => { preview = p; listeners.forEach((f) => f()); };
const subscribe = (f: () => void) => { listeners.add(f); return () => { listeners.delete(f); }; };
export const useLookPreview = () => useSyncExternalStore(subscribe, () => preview, () => null);

/** Asks the server again when a festival or a planned theme begins or ends. */
export function useLookClock(look: Look | null | undefined, again: () => void) {
  const at = look?.nextChangeAt;
  useEffect(() => { if (!at) return; const wait = +new Date(at) - Date.now() + 1500; if (wait > 2 ** 31 - 1) return; const t = setTimeout(again, Math.max(wait, 5000)); return () => clearTimeout(t); }, [at]); // eslint-disable-line react-hooks/exhaustive-deps
}

export type Place = EffectPlace | "work";
export interface Dress { mode: Mode; style: CSSProperties; attrs: Record<string, string>; event: LookEvent | null; effects: { key: EffectKey; intensity: number; duration: number; every: number; colors: string[] }[]; themed: boolean; size: number }

/** Turns the look into variables and attributes for the root element of a page. */
export function dress(look: Look | null | undefined, p: LookPreview | null, wanted: Mode, place: Place): Dress {
  const spec = p && p.spec !== undefined ? p.spec : look?.theme?.spec ?? null; const event = p && p.event !== undefined ? p.event : look?.event ?? null; const settings = p?.effects ?? look?.effects;
  const t = spec ? themeLook(spec, wanted) : null; const mode = t?.mode ?? wanted; const fest = event ? festivalVars(event.look, mode === "dark") : null; const show = place !== "work";
  // Pages people work on only take the menu of a festival; colours of data, buttons and forms stay as they are.
  const { "--hero-1": h1, "--hero-2": h2, ...side } = fest ?? {}; const style = { ...(t?.vars ?? {}), ...side, ...(fest && show ? { "--hero-1": h1, "--hero-2": h2 } : {}) } as CSSProperties;
  const off = settings ? (Object.keys(settings) as EffectKey[]).filter((k) => !settings[k].on) : [];
  const attrs: Record<string, string> = { ...(t?.attrs ?? {}), "data-place": place, ...(event ? { "data-festival": event.key ?? "OWN", "data-fpattern": event.look.pattern } : {}), ...(off.length ? { "data-fx-off": off.join(" ") } : {}) };
  const colors = event ? event.look.colors : [String((t?.vars ?? {})["--theme-1"] ?? "#6d4aff"), String((t?.vars ?? {})["--theme-2"] ?? "#ff5c8a"), String((t?.vars ?? {})["--theme-3"] ?? "#12b5cb")];
  const effects: Dress["effects"] = [];
  if (settings && show) {
    const mine = event && event.animation && (p ? true : look?.seasonalEffects) && (PARTICLE_EFFECTS as string[]).includes(event.effect) ? (event.effect as EffectKey) : null;
    if (mine && (settings[mine].places.includes(place as EffectPlace) || !settings[mine].on)) effects.push({ key: mine, intensity: settings[mine].intensity, duration: settings[mine].duration || (place === "login" ? 0 : 14), every: settings[mine].every, colors: event!.look.colors });
    for (const k of PARTICLE_EFFECTS) if (k !== mine && settings[k].on && settings[k].places.includes(place as EffectPlace) && effects.length < 2) effects.push({ key: k, intensity: settings[k].intensity, duration: settings[k].duration, every: settings[k].every, colors });
  }
  return { mode, style, attrs, event, effects, themed: !!t, size: spec?.size ?? 16 };
}

const LAST = "sbx-org-slug";
export const rememberOrganisation = (slug: string | undefined) => { try { if (slug) localStorage.setItem(LAST, slug); } catch { /* private mode */ } };
export const lastOrganisation = () => { try { return localStorage.getItem(LAST); } catch { return null; } };

/** Colours for the lines and parts of a chart: those of the active theme, or the given ones in the original look. */
export function useSeries(own: string[], look: Look | null | undefined): string[] {
  const p = useLookPreview(); const spec = p && "spec" in p ? p.spec : look?.theme?.spec; if (!spec) return own;
  const v = themeLook(spec, spec.mode === "dark" ? "dark" : "light").vars; const s = Object.keys(v).filter((k) => /^--v\d+$/.test(k)).map((k) => v[k]); return own.map((_, i) => s[i % s.length]);
}
