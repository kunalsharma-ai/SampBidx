import { SITE_THEMES, contrastRatio, type SiteData } from "@sampbidx/core";

/**
 * Colours of the public website. Four colours describe a theme; everything else is worked out here for the light and
 * the dark mode, and moved until text can be read on it (4.6 : 1 or more).
 */
export const SITE_LOOK = "sbx-site-look";
const rgb = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const mix = (a: string, b: string, t: number) => { const x = rgb(a), y = rgb(b); return `#${x.map((v, i) => Math.round(v + (y[i] - v) * t).toString(16).padStart(2, "0")).join("")}`; };
const until = (c: string, on: string, toward: string, min = 4.6) => { for (let t = 0; t <= 1; t += 0.04) { const m = mix(c, toward, t); if (contrastRatio(m, on) >= min) return m; } return toward; };

export function themeVars(c: readonly string[], dark: boolean): Record<string, string> {
  const [a, b, x, y] = c;
  const bg = dark ? mix("#070b17", a, 0.09) : mix("#ffffff", a, 0.022), tint = dark ? mix("#0b1122", a, 0.15) : mix("#ffffff", a, 0.075), card = dark ? mix("#10182d", a, 0.14) : "#ffffff";
  const worst = dark ? card : tint, ink = dark ? "#f1f5ff" : mix("#0b1226", a, 0.12);
  return {
    "--c1": a, "--c2": b, "--c3": x, "--c4": y, "--bg": bg, "--tint": tint, "--card": card, "--ink": ink, "--mut": until(dark ? mix("#a3b0c9", b, 0.08) : mix("#4d5a72", a, 0.1), worst, ink, 5),
    "--line": dark ? mix(card, b, 0.24) : mix("#ffffff", a, 0.17), "--accent": until(dark ? b : a, worst, dark ? "#ffffff" : "#0a1030"), "--accent-3": until(x, worst, dark ? "#ffffff" : "#0a1030"),
    // White text stands on these
    "--deep1": until(a, "#ffffff", "#0a1030", 4.8), "--deep2": until(b, "#ffffff", "#0a1030", 4.8), "--night": mix("#080d1f", a, 0.24), "--night2": mix("#0c1430", a, 0.42),
  };
}
const css = (v: Record<string, string>) => Object.entries(v).map(([k, x]) => `${k}:${x}`).join(";");

/** One rule per theme and mode. `accent` is the main colour the Console chose for the first theme. */
export function siteCss(look: SiteData): string {
  return SITE_THEMES.map((t) => {
    const c = t.key === look.theme && look.accent ? [String(look.accent), ...t.c.slice(1)] : t.c;
    return `.site[data-theme=${t.key}]{${css(themeVars(c, false))}}.site.mode-dark[data-theme=${t.key}]{${css(themeVars(c, true))}}`;
  }).join("");
}

/** Runs before the first picture is drawn, so a saved choice never flashes in after the default one. */
export function earlyScript(look: SiteData): string {
  const d = JSON.stringify({ theme: look.theme, mode: look.mode, may: look.mayChoose === true, themes: look.themes });
  return `(function(){var e=document.currentScript.parentElement,d=${d},s={};try{if(d.may)s=JSON.parse(localStorage.getItem("${SITE_LOOK}")||"{}")}catch(x){}var t=d.themes.indexOf(s.theme)>=0?s.theme:d.theme,m=/^(light|dark|system)$/.test(s.mode)?s.mode:d.mode;e.dataset.theme=t;if(m==="system")m=matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light";e.classList.toggle("mode-dark",m==="dark");e.classList.toggle("mode-light",m!=="dark")})()`;
}
