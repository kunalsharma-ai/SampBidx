/**
 * Themes of the application itself. They are independent of the e-mail designs.
 * A theme names its character (a few colours, type, shapes, surfaces); the resolver turns it into the CSS variables the
 * shared components already read, for light and dark mode, and keeps every text readable.
 */
import { isHex, mixHex, readableOn, underWhite } from "./colors";
import { contrastRatio, inkFor } from "./themes";

export const THEME_FONTS: { key: string; name: string; stack: string }[] = [
  { key: "source", name: "Source Sans 3", stack: "\"Source Sans 3 Variable\", ui-sans-serif, system-ui" }, { key: "franklin", name: "Libre Franklin", stack: "\"Libre Franklin Variable\", ui-sans-serif, system-ui" },
  { key: "open", name: "Open Sans", stack: "\"Open Sans Variable\", ui-sans-serif, system-ui" }, { key: "plex", name: "IBM Plex Sans", stack: "\"IBM Plex Sans\", ui-sans-serif, system-ui" },
  { key: "serif", name: "Source Serif 4", stack: "\"Source Serif 4 Variable\", ui-serif, Georgia, serif" }, { key: "system", name: "System font", stack: "ui-sans-serif, system-ui, sans-serif" },
];
/** Fonts that were offered before. Saved themes may still name them; they get the font that took their place. */
const FORMER_FONTS: Record<string, string> = { jakarta: "source", inter: "source", grotesk: "plex", outfit: "franklin", nunito: "open", lora: "serif" };
const fontKey = (v: unknown) => (typeof v === "string" && Object.hasOwn(FORMER_FONTS, v) ? FORMER_FONTS[v] : v);
export const THEME_CHOICES = {
  shadow: { none: "None", soft: "Soft", lifted: "Lifted", glow: "Glow" },
  card: { solid: "Solid", glass: "Glass", outline: "Outline", flat: "Flat", gradient: "Gradient edge" },
  sidebar: { night: "Dark", light: "Light", brand: "Brand colour", gradient: "Gradient", glass: "Glass" },
  header: { blur: "See-through", solid: "Solid", brand: "Brand line", gradient: "Gradient" },
  pattern: { mesh: "Colour clouds", plain: "Plain", grid: "Grid", dots: "Dots", stars: "Stars", aurora: "Aurora", waves: "Waves", paper: "Paper", rays: "Rays" },
  button: { gradient: "Gradient", solid: "Solid", outline: "Outline", glow: "Glow", soft: "Soft" },
  nav: { tile: "Tiles", bar: "Side bar", fill: "Filled", line: "Lines" },
  spacing: { compact: "Compact", comfortable: "Comfortable", roomy: "Roomy" },
  sidebarSize: { narrow: "Narrow", standard: "Standard", wide: "Wide" },
} as const;
type Choice<K extends keyof typeof THEME_CHOICES> = keyof (typeof THEME_CHOICES)[K];

export const THEME_COLORS = {
  primary: "Primary", secondary: "Secondary", accent: "Accent", background: "Page background", surface: "Cards", sidebar: "Side menu", sidebarText: "Side menu text", menuActive: "Active menu", header: "Header", button: "Button", buttonText: "Button text", border: "Borders", text: "Text", muted: "Quiet text",
  ok: "Success", warn: "Warning", bad: "Error",
} as const;
export type ThemeColor = keyof typeof THEME_COLORS;
export interface ThemeSpec {
  /** auto: follows the person's light or dark choice */
  mode: "light" | "dark" | "auto";
  colors: Partial<Record<ThemeColor, string>> & { primary: string; secondary: string; accent: string };
  charts?: string[];
  font: string; headFont: string; size: number; weight: number; headWeight: number; line: number; tracking: number;
  radius: number; buttonRadius: number; shadow: Choice<"shadow">; card: Choice<"card">; sidebar: Choice<"sidebar">; header: Choice<"header">; pattern: Choice<"pattern">; button: Choice<"button">; nav: Choice<"nav">; spacing: Choice<"spacing">; sidebarSize: Choice<"sidebarSize">; collapsed: boolean;
}
export interface AppTheme { key: string; name: string; description: string; group: "standard" | "creative"; spec: ThemeSpec }

const BASE: Omit<ThemeSpec, "colors"> = { mode: "auto", font: "source", headFont: "source", size: 16, weight: 400, headWeight: 700, line: 1.5, tracking: 0, radius: 22, buttonRadius: 14, shadow: "soft", card: "solid", sidebar: "night", header: "blur", pattern: "mesh", button: "gradient", nav: "tile", spacing: "comfortable", sidebarSize: "standard", collapsed: false };
const t = (group: AppTheme["group"], key: string, name: string, description: string, colors: ThemeSpec["colors"], more: Partial<Omit<ThemeSpec, "colors">> = {}): AppTheme => ({ key, name, description, group, spec: { ...BASE, ...more, colors } });

export const APP_THEMES: AppTheme[] = [
  t("standard", "premium_light", "Premium Light", "Bright, soft cards with an indigo touch.", { primary: "#4f46e5", secondary: "#7c3aed", accent: "#0ea5e9", background: "#f6f7fd", surface: "#ffffff" }, { mode: "light", font: "source", headFont: "franklin", radius: 20 }),
  t("standard", "premium_dark", "Premium Dark", "Deep neutral surfaces with warm gold.", { primary: "#f0b429", secondary: "#f97316", accent: "#60a5fa", background: "#0c0d12", surface: "#16181f", sidebar: "#08090d" }, { mode: "dark", font: "source", headFont: "franklin", radius: 18, pattern: "plain", shadow: "lifted" }),
  t("standard", "midnight_navy", "Midnight Navy", "Navy blue rooms with silver light.", { primary: "#7aa2f7", secondary: "#3b5bdb", accent: "#e0b973", background: "#0a1326", surface: "#111d38", sidebar: "#060c1a" }, { mode: "dark", font: "plex", headFont: "plex", radius: 12, buttonRadius: 8, pattern: "grid", button: "solid", nav: "bar" }),
  t("standard", "royal_blue", "Royal Blue", "Confident blue with a coloured side menu.", { primary: "#1d4ed8", secondary: "#1e3a8a", accent: "#f59e0b" }, { sidebar: "brand", radius: 16, buttonRadius: 10, button: "solid", nav: "fill" }),
  t("standard", "ocean_blue", "Ocean Blue", "Fresh teal and blue with gentle waves.", { primary: "#0369a1", secondary: "#0891b2", accent: "#14b8a6" }, { font: "open", headFont: "open", pattern: "waves", radius: 24, buttonRadius: 999, sidebar: "gradient" }),
  t("standard", "modern_purple", "Modern Purple", "Violet and pink with round shapes.", { primary: "#7c3aed", secondary: "#db2777", accent: "#06b6d4" }, { font: "franklin", headFont: "franklin", radius: 28, buttonRadius: 999, shadow: "glow" }),
  t("standard", "emerald_green", "Emerald Green", "Calm green with a light side menu.", { primary: "#047857", secondary: "#0d9488", accent: "#ca8a04" }, { sidebar: "light", radius: 18, pattern: "dots", nav: "bar", button: "solid" }),
  t("standard", "graphite_black", "Graphite Black", "Black and graphite, sharp corners.", { primary: "#e5e7eb", secondary: "#9ca3af", accent: "#fb923c", background: "#101011", surface: "#1a1b1d", sidebar: "#050505", button: "#f4f4f5", buttonText: "#111111" }, { mode: "dark", font: "plex", headFont: "plex", radius: 6, buttonRadius: 4, card: "outline", shadow: "none", pattern: "plain", button: "solid", nav: "line", header: "solid" }),
  t("standard", "minimal_white", "Minimal White", "White, black type and nothing else.", { primary: "#18181b", secondary: "#52525b", accent: "#2563eb", background: "#ffffff", surface: "#ffffff", sidebar: "#fafafa", border: "#e4e4e7" }, { mode: "light", font: "source", headFont: "source", radius: 8, buttonRadius: 6, card: "outline", shadow: "none", sidebar: "light", header: "solid", pattern: "plain", button: "solid", nav: "line" }),
  t("standard", "elegant_grey", "Elegant Grey", "Soft greys with serif headings.", { primary: "#4b5563", secondary: "#6b7280", accent: "#a16207" }, { font: "plex", headFont: "serif", headWeight: 600, radius: 10, buttonRadius: 8, card: "flat", pattern: "paper", button: "solid", sidebar: "light" }),
  t("standard", "deep_space", "Deep Space", "A starry night with violet light.", { primary: "#a78bfa", secondary: "#6366f1", accent: "#22d3ee", background: "#07061a", surface: "#13112e", sidebar: "#050414" }, { mode: "dark", font: "plex", headFont: "plex", pattern: "stars", card: "glass", shadow: "glow", button: "glow" }),
  t("standard", "aurora", "Aurora Gradient", "Northern lights behind clear glass.", { primary: "#0f766e", secondary: "#7c3aed", accent: "#22c55e" }, { font: "franklin", headFont: "franklin", pattern: "aurora", card: "glass", sidebar: "glass", radius: 26, buttonRadius: 16 }),
  t("creative", "glassmorphism", "Glassmorphism", "Frosted panes over colour clouds.", { primary: "#6366f1", secondary: "#ec4899", accent: "#06b6d4", background: "#e8ecff" }, { mode: "light", font: "franklin", headFont: "franklin", card: "glass", sidebar: "glass", radius: 30, buttonRadius: 18, shadow: "lifted" }),
  t("creative", "modern_gradient", "Modern Gradient", "Gradient edges and a gradient menu.", { primary: "#db2777", secondary: "#7c3aed", accent: "#f59e0b" }, { card: "gradient", sidebar: "gradient", header: "gradient", radius: 22, buttonRadius: 999 }),
  t("creative", "luxury_dark", "Luxury Dark", "Black velvet, gold lines, serif type.", { primary: "#d4af61", secondary: "#8c6d2f", accent: "#e7d3a1", background: "#0d0b07", surface: "#17140d", sidebar: "#080704", border: "#3a3120" }, { mode: "dark", font: "plex", headFont: "serif", headWeight: 600, card: "outline", radius: 4, buttonRadius: 2, shadow: "none", pattern: "rays", button: "outline", nav: "line", tracking: 0.01 }),
  t("creative", "neon_accent", "Neon Accent", "Dark console with glowing neon.", { primary: "#39ff9f", secondary: "#00d4ff", accent: "#ff3dcb", background: "#070a10", surface: "#0e141d", sidebar: "#04060a", buttonText: "#03130b" }, { mode: "dark", font: "plex", headFont: "plex", pattern: "grid", card: "outline", radius: 10, buttonRadius: 8, shadow: "glow", button: "glow", nav: "bar" }),
  t("creative", "frosted_glass", "Frosted Glass", "Cool white glass with an icy blue tone.", { primary: "#0e7490", secondary: "#38bdf8", accent: "#818cf8", background: "#eaf4fa" }, { mode: "light", font: "open", headFont: "open", card: "glass", sidebar: "light", radius: 24, buttonRadius: 14, pattern: "aurora", button: "soft" }),
  t("creative", "soft_pastel", "Soft Pastel", "Gentle pastels and very round shapes.", { primary: "#be5b8f", secondary: "#8f7ad6", accent: "#5aa9a3", background: "#fdf5f8", surface: "#ffffff" }, { mode: "light", font: "open", headFont: "open", radius: 32, buttonRadius: 999, card: "flat", shadow: "soft", sidebar: "light", pattern: "dots", button: "soft", spacing: "roomy" }),
  t("creative", "minimal_corporate", "Minimal Corporate", "Dense and factual, for long lists.", { primary: "#0f4c81", secondary: "#334155", accent: "#0ea5e9" }, { font: "plex", headFont: "plex", radius: 6, buttonRadius: 5, card: "outline", shadow: "none", header: "brand", pattern: "plain", button: "solid", nav: "fill", spacing: "compact", sidebarSize: "narrow", size: 15 }),
  t("creative", "futuristic_tech", "Futuristic Tech", "Cyan light on a technical grid.", { primary: "#22d3ee", secondary: "#3b82f6", accent: "#a3e635", background: "#050d14", surface: "#0b1a26", sidebar: "#030910" }, { mode: "dark", font: "plex", headFont: "plex", pattern: "grid", card: "gradient", radius: 8, buttonRadius: 6, shadow: "glow", button: "outline", nav: "bar", tracking: 0.01 }),
  t("creative", "elegant_executive", "Elegant Executive", "Ivory paper, bottle green, serif headings.", { primary: "#14532d", secondary: "#854d0e", accent: "#b45309", background: "#f8f5ee", surface: "#fffdf8", sidebar: "#10261b", border: "#e3dccb" }, { mode: "light", font: "plex", headFont: "serif", headWeight: 600, radius: 8, buttonRadius: 6, card: "solid", pattern: "paper", button: "solid", nav: "line" }),
  t("creative", "modern_colorful", "Modern Colorful", "Many bright colours, bold type.", { primary: "#e11d48", secondary: "#f59e0b", accent: "#2563eb" }, { font: "franklin", headFont: "franklin", headWeight: 700, card: "gradient", radius: 24, buttonRadius: 12, pattern: "mesh", nav: "fill", spacing: "roomy" }),
];
export const appTheme = (key: string | null | undefined) => APP_THEMES.find((x) => x.key === key);
export const SIGNATURE = "signature";

const oneOf = <K extends keyof typeof THEME_CHOICES>(k: K, v: unknown, other: Choice<K>): Choice<K> => (typeof v === "string" && v in THEME_CHOICES[k] ? (v as Choice<K>) : other);
const num = (v: unknown, min: number, max: number, other: number) => (typeof v === "number" && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : other);
/** Takes only known fields with sensible values, so a saved theme can never break the interface. */
export function cleanTheme(input: unknown): ThemeSpec {
  const i = (input ?? {}) as Partial<ThemeSpec> & Record<string, unknown>; const c = (i.colors ?? {}) as Record<string, unknown>;
  const colors = Object.fromEntries((Object.keys(THEME_COLORS) as ThemeColor[]).filter((k) => isHex(c[k])).map((k) => [k, (c[k] as string).toLowerCase()])) as ThemeSpec["colors"];
  colors.primary ??= "#4f46e5"; colors.secondary ??= "#7c3aed"; colors.accent ??= "#0ea5e9";
  const font = (v: unknown, other: string) => THEME_FONTS.find((f) => f.key === fontKey(v))?.key ?? other;
  const charts = Array.isArray(i.charts) ? i.charts.filter(isHex).slice(0, 8) : [];
  return {
    mode: i.mode === "light" || i.mode === "dark" ? i.mode : "auto", colors, ...(charts.length ? { charts } : {}), font: font(i.font, BASE.font), headFont: font(i.headFont, BASE.headFont), size: num(i.size, 13, 19, 16), weight: num(i.weight, 300, 600, 400), headWeight: num(i.headWeight, 500, 900, 700), line: num(i.line, 1.25, 1.9, 1.5), tracking: num(i.tracking, -0.03, 0.08, 0),
    radius: num(i.radius, 0, 36, BASE.radius), buttonRadius: num(i.buttonRadius, 0, 999, BASE.buttonRadius), shadow: oneOf("shadow", i.shadow, "soft"), card: oneOf("card", i.card, "solid"), sidebar: oneOf("sidebar", i.sidebar, "night"), header: oneOf("header", i.header, "blur"), pattern: oneOf("pattern", i.pattern, "mesh"), button: oneOf("button", i.button, "gradient"),
    nav: oneOf("nav", i.nav, "tile"), spacing: oneOf("spacing", i.spacing, "comfortable"), sidebarSize: oneOf("sidebarSize", i.sidebarSize, "standard"), collapsed: i.collapsed === true,
  };
}

export interface ThemeLook { mode: "light" | "dark"; vars: Record<string, string>; attrs: Record<string, string> }
/** Everything the page needs to wear a theme. */
export function themeLook(spec: ThemeSpec, wanted: "light" | "dark"): ThemeLook {
  const mode = spec.mode === "auto" ? wanted : spec.mode; const dark = mode === "dark"; const c = spec.colors;
  // Colours chosen for one mode do not fit the other one; there they are derived from the main colour.
  const own = (k: ThemeColor) => (spec.mode === "auto" && dark && ["background", "surface", "text", "muted", "border", "header", "sidebar", "sidebarText"].includes(k) ? undefined : c[k]);
  const bg = own("background") ?? (dark ? mixHex(c.primary, "#090b14", 0.93) : mixHex(c.primary, "#fbfcff", 0.955));
  const surface = own("surface") ?? (dark ? mixHex(c.primary, "#141826", 0.9) : "#ffffff");
  const text = readableOn(own("text") ?? (dark ? mixHex(c.primary, "#f4f6ff", 0.94) : mixHex(c.primary, "#10131f", 0.9)), surface, 7);
  const muted = readableOn(own("muted") ?? mixHex(text, surface, 0.34), surface, 4.6);
  const border = own("border") ?? mixHex(text, surface, dark ? 0.84 : 0.88);
  const accent = readableOn(c.primary, surface, 4.5), accent2 = readableOn(c.secondary, surface, 3), accent3 = readableOn(c.accent, surface, 3);
  const brandBar = underWhite(dark ? mixHex(c.primary, "#05070f", 0.55) : c.primary, 8.2); const brandBar2 = underWhite(mixHex(c.secondary, "#05070f", dark ? 0.6 : 0.2), 8.2);
  const sideBase = own("sidebar") ?? { night: mixHex(c.primary, "#0a0e1c", 0.9), light: dark ? mixHex(surface, "#000000", 0.15) : mixHex(c.primary, "#ffffff", 0.96), brand: brandBar, gradient: brandBar, glass: dark ? mixHex(surface, "#000000", 0.1) : mixHex(c.primary, "#ffffff", 0.93) }[spec.sidebar];
  const sideText = readableOn(own("sidebarText") ?? (contrastRatio("#ffffff", sideBase) > 4.5 ? "#f1f4ff" : mixHex(c.primary, "#111827", 0.8)), sideBase, 7);
  const sidebarBg = spec.sidebar === "gradient" && !own("sidebar") ? `linear-gradient(185deg, ${brandBar}, ${brandBar2})` : spec.sidebar === "glass" ? `color-mix(in srgb, ${sideBase} 72%, transparent)` : sideBase;
  const btn = c.button ?? c.primary, btnInk = c.buttonText && contrastRatio(c.buttonText, btn) >= 3 ? c.buttonText : inkFor(btn);
  // White or black text has to be readable on the whole gradient, so its second colour moves towards the first when needed.
  let btn2 = c.secondary; for (let i = 0; i < 12 && contrastRatio(btnInk, btn2) < 4; i++) btn2 = mixHex(btn2, btn, 0.3);
  const stack = (k: string) => THEME_FONTS.find((f) => f.key === fontKey(k))?.stack ?? THEME_FONTS[0].stack; const glow = `${c.primary}66`;
  const shadow = { none: "none", soft: `0 22px 48px -28px ${dark ? "rgba(0,0,0,.8)" : `${mixHex(c.primary, "#1b2040", 0.6)}55`}, 0 1px 4px ${dark ? "rgba(0,0,0,.35)" : "rgba(20,24,50,.05)"}`, lifted: `0 30px 60px -26px ${dark ? "rgba(0,0,0,.95)" : "rgba(24,28,60,.38)"}, 0 4px 12px ${dark ? "rgba(0,0,0,.4)" : "rgba(20,24,50,.07)"}`, glow: `0 0 0 1px ${c.primary}22, 0 18px 46px -22px ${glow}` }[spec.shadow];
  const charts = [...(spec.charts ?? []), c.primary, c.accent, c.secondary, mixHex(c.primary, c.accent, 0.5), "#f59e0b", "#14b8a6", "#ec4899", "#8b5cf6"].map((x) => readableOn(x, surface, 2.6)).slice(0, 8);
  const statusOf = (k: "ok" | "warn" | "bad", other: string) => readableOn(c[k] ?? other, surface, 4.5);
  const vars: Record<string, string> = {
    "--bg": bg, "--bg-2": mixHex(bg, c.primary, 0.05), "--surface": spec.card === "glass" ? `color-mix(in srgb, ${surface} ${dark ? 62 : 66}%, transparent)` : surface, "--surface-2": mixHex(surface, c.primary, dark ? 0.1 : 0.055), "--surface-solid": surface, "--text": text, "--muted": muted, "--border": border,
    "--accent": accent, "--accent-2": accent2, "--accent-3": accent3, "--accent-ink": inkFor(accent), "--ring": `${c.primary}59`, "--ok": statusOf("ok", dark ? "#34d399" : "#0e9f6e"), "--warn": statusOf("warn", dark ? "#fbbf24" : "#c27803"), "--bad": statusOf("bad", dark ? "#fb7185" : "#dc2626"),
    "--radius": `${spec.radius}px`, "--radius-sm": `${Math.round(Math.min(18, spec.radius * 0.62))}px`, "--button-radius": `${spec.buttonRadius}px`, "--shadow": shadow, "--font": stack(spec.font), "--head-font": stack(spec.headFont), "--head-weight": String(spec.headWeight), "--body-weight": String(spec.weight), "--line": String(spec.line), "--tracking": `${spec.tracking}em`, "--size": `${spec.size}px`,
    "--sidebar-bg": sidebarBg, "--sidebar-ink": sideText, "--sidebar-solid": sideBase, "--menu-active": c.menuActive ?? c.primary, "--button-bg": spec.button === "gradient" || spec.button === "glow" ? `linear-gradient(135deg, ${btn}, ${btn2})` : btn, "--button-ink": btnInk, "--button-solid": btn, "--glow": glow,
    "--header-bg": own("header") ?? { blur: `color-mix(in srgb, ${surface} 76%, transparent)`, solid: surface, brand: surface, gradient: `linear-gradient(90deg, color-mix(in srgb, ${c.primary} 16%, ${surface}), color-mix(in srgb, ${c.secondary} 16%, ${surface}))` }[spec.header],
    "--theme-1": c.primary, "--theme-2": c.secondary, "--theme-3": c.accent, "--hero-1": underWhite(mixHex(c.primary, "#070a18", 0.45), 8), "--hero-2": underWhite(mixHex(c.secondary, "#070a18", 0.4), 7), "--side-width": { narrow: "256px", standard: "292px", wide: "324px" }[spec.sidebarSize],
    ...Object.fromEntries(charts.map((x, i) => [`--v${i + 1}`, x])), colorScheme: mode,
  };
  return { mode, vars, attrs: { "data-look": "theme", "data-card": spec.card, "data-side": spec.sidebar, "data-head": spec.header, "data-pattern": spec.pattern, "data-btn": spec.button, "data-nav": spec.nav, "data-space": spec.spacing } };
}

export interface ContrastCheck { what: string; ratio: number; needed: number; ok: boolean }
/** Readability of the colours as they were chosen, before the resolver corrects them. */
export function themeContrast(spec: ThemeSpec): ContrastCheck[] {
  const c = spec.colors; const light = spec.mode !== "dark"; const bg = c.background ?? (light ? "#f8f9ff" : "#0b0e18"), surface = c.surface ?? (light ? "#ffffff" : "#151926"); const text = c.text ?? (light ? "#131624" : "#f1f4ff");
  const check = (what: string, a: string, b: string, needed: number): ContrastCheck => { const ratio = Math.round(contrastRatio(a, b) * 10) / 10; return { what, ratio, needed, ok: ratio >= needed }; };
  const out = [check("Text on cards", text, surface, 4.5), check("Text on the page", text, bg, 4.5), check("Main colour on cards", c.primary, surface, 3), check("Text on buttons", c.buttonText ?? inkFor(c.button ?? c.primary), c.button ?? c.primary, 4.5)];
  if (c.muted) out.push(check("Quiet text on cards", c.muted, surface, 4.5));
  if (c.sidebar || c.sidebarText) { const side = c.sidebar ?? "#0a0e1c"; out.push(check("Side menu text", c.sidebarText ?? inkFor(side), side, 4.5)); }
  return out;
}

// ------------------------------------------------------------------ effects

export const EFFECTS = {
  particles: { name: "Floating particles", hint: "Small points of light drift through the background.", places: true }, confetti: { name: "Confetti", hint: "Coloured paper falls in short bursts.", places: true }, snow: { name: "Snowfall", hint: "Quiet flakes from top to bottom.", places: true }, lights: { name: "Light effects", hint: "Soft beams and twinkling lights.", places: true },
  petals: { name: "Petals", hint: "Marigold and rose petals sail down.", places: true }, colours: { name: "Colour powder", hint: "Clouds of colour rise and fade.", places: true }, lanterns: { name: "Lanterns", hint: "Warm lanterns rise slowly.", places: true }, background: { name: "Background movement", hint: "The colour clouds move slowly.", places: false },
  gradient: { name: "Gradient animation", hint: "Title areas change colour gently.", places: false }, glow: { name: "Glow", hint: "Buttons and active entries shine.", places: false }, icons: { name: "Animated icons", hint: "Icons react when you point at them.", places: false }, transitions: { name: "Page transitions", hint: "Pages fade in when they open.", places: false },
  buttons: { name: "Button interaction", hint: "Buttons lift and sink.", places: false }, entrance: { name: "Dashboard entrance", hint: "Cards arrive one after the other.", places: false }, welcome: { name: "Welcome animation", hint: "The greeting after signing in.", places: false },
} as const;
export type EffectKey = keyof typeof EFFECTS;
export type EffectPlace = "login" | "home" | "dashboards" | "studio";
export const EFFECT_PLACES: Record<EffectPlace, string> = { login: "Sign-in page", home: "Main dashboard", dashboards: "Dashboards", studio: "Design Studio" };
/** intensity 1 to 5; duration in seconds, 0 for as long as the page is open; every: minutes between bursts */
export interface EffectSetting { on: boolean; intensity: number; duration: number; every: number; places: EffectPlace[] }
export type EffectSettings = Record<EffectKey, EffectSetting>;
export const PARTICLE_EFFECTS: EffectKey[] = ["particles", "confetti", "snow", "lights", "petals", "colours", "lanterns"];
export function cleanEffects(input: unknown): EffectSettings {
  const i = (input ?? {}) as Record<string, Partial<EffectSetting>>; const always = ["background", "gradient", "glow", "icons", "transitions", "buttons", "entrance", "welcome"];
  return Object.fromEntries((Object.keys(EFFECTS) as EffectKey[]).map((k) => {
    const v = i[k] ?? {}; const places = Array.isArray(v.places) ? v.places.filter((p): p is EffectPlace => typeof p === "string" && p in EFFECT_PLACES) : (["login", "home", "dashboards"] as EffectPlace[]);
    return [k, { on: typeof v.on === "boolean" ? v.on : always.includes(k), intensity: Math.round(num(v.intensity, 1, 5, 2)), duration: Math.round(num(v.duration, 0, 120, 0)), every: Math.round(num(v.every, 0, 60, 0)), places }];
  })) as EffectSettings;
}
