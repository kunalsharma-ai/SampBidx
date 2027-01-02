import { SITE_THEMES, contrastRatio, type SiteData } from "@sampbidx/core";

/** The colours of the public website. Each theme is a complete look (see SITE_THEMES); only a few in-between tones are worked out here. */
export const SITE_LOOK = "sbx-site-look";
type Theme = (typeof SITE_THEMES)[number];
const rgb = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const mix = (a: string, b: string, t: number) => { const x = rgb(a), y = rgb(b); return `#${x.map((v, i) => Math.round(v + (y[i] - v) * t).toString(16).padStart(2, "0")).join("")}`; };
/** Moves a colour until it can be read on its ground. */
const until = (c: string, on: string, toward: string, min = 4.6) => { for (let t = 0; t <= 1; t += 0.04) { const m = mix(c, toward, t); if (contrastRatio(m, on) >= min) return m; } return toward; };

export function themeVars(t: Theme, own = ""): Record<string, string> {
  const worst = t.dark ? t.card : t.tint, accent = own ? until(own, worst, t.dark ? "#ffffff" : "#0a0f1e") : t.accent, room = own ? until(own, "#ffffff", "#0a0f1e", 6) : t.rooms[0];
  return {
    "--c1": own || t.c[0], "--c2": t.c[1], "--c3": t.c[2], "--c4": t.c[3], "--bg": t.ground, "--tint": t.tint, "--card": t.card, "--ink": t.ink, "--mut": t.mut, "--line": t.line, "--accent": accent, "--btn": t.btn, "--btn-ink": t.btnInk,
    "--btn-2": mix(t.btn, "#ffffff", 0.22), "--night": t.night, "--night2": mix(t.night, "#ffffff", 0.08), "--hot": t.btn, "--on-night": mix(t.btn, "#ffffff", 0.3), "--room1": room, "--room2": t.rooms[1], "--room3": t.rooms[2], "--room4": t.rooms[3],
  };
}
const css = (v: Record<string, string>) => Object.entries(v).map(([k, x]) => `${k}:${x}`).join(";");

/** One rule per theme. `accent` is the main colour the Console chose for the first theme. */
export const siteCss = (look: SiteData): string => SITE_THEMES.map((t) => `.site[data-theme=${t.key}]{${css(themeVars(t, t.key === look.theme ? String(look.accent ?? "") : ""))}}`).join("");
export const isDark = (key: unknown) => SITE_THEMES.find((t) => t.key === key)?.dark === true;

/** Runs before the first picture is drawn, so a saved choice never flashes in after the default one. */
export function earlyScript(look: SiteData): string {
  const d = JSON.stringify({ theme: look.theme, system: look.mode === "system", may: look.mayChoose === true, themes: look.themes, dark: SITE_THEMES.filter((t) => t.dark).map((t) => t.key) });
  return `(function(){var e=document.currentScript.parentElement,d=${d},s={};try{if(d.may)s=JSON.parse(localStorage.getItem("${SITE_LOOK}")||"{}")}catch(x){}var t=d.themes.indexOf(s.theme)>=0?s.theme:d.system&&matchMedia("(prefers-color-scheme: dark)").matches?"midnight":d.theme,k=d.dark.indexOf(t)>=0;e.dataset.theme=t;e.classList.toggle("mode-dark",k);e.classList.toggle("mode-light",!k)})()`;
}
