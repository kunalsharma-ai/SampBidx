/** Theme library (spec section 9.1). Each theme is a set of CSS variables applied on <html>. */
export interface Theme { key: string; name: string; mode: "light" | "dark"; vars: Record<string, string> }

const t = (key: string, name: string, mode: "light" | "dark", bg: string, bg2: string, surface: string, text: string, muted: string, accent: string, accent2: string, border: string): Theme => ({
  key, name, mode,
  vars: { "--bg": bg, "--bg-2": bg2, "--surface": surface, "--text": text, "--muted": muted, "--accent": accent, "--accent-2": accent2, "--border": border },
});

export const THEMES: Theme[] = [
  t("pearl", "Pearl White Luxury", "light", "#f8fafc", "#eef2ff", "rgba(255,255,255,0.72)", "#0f172a", "#475569", "#e0452b", "#f59e0b", "rgba(15,23,42,0.08)"),
  t("ocean", "Ocean Glass", "light", "#f0f9ff", "#e0f2fe", "rgba(255,255,255,0.7)", "#0c1a2b", "#3f5873", "#0369a1", "#06b6d4", "rgba(3,105,161,0.14)"),
  t("emerald", "Emerald Mint", "light", "#f0fdf4", "#dcfce7", "rgba(255,255,255,0.7)", "#052e16", "#3f6152", "#047857", "#14b8a6", "rgba(4,120,87,0.14)"),
  t("lavender", "Lavender Intelligence", "light", "#faf5ff", "#ede9fe", "rgba(255,255,255,0.7)", "#1e1033", "#5b4b73", "#6d28d9", "#db2777", "rgba(109,40,217,0.14)"),
  t("rose", "Rose Quartz", "light", "#fff1f2", "#fce7f3", "rgba(255,255,255,0.72)", "#3b0a1a", "#6b4553", "#be123c", "#f472b6", "rgba(190,18,60,0.14)"),
  t("arctic", "Arctic Blue", "light", "#f1f5f9", "#e2e8f0", "rgba(255,255,255,0.75)", "#0f172a", "#475569", "#1d4ed8", "#38bdf8", "rgba(29,78,216,0.14)"),
  t("amethyst", "Royal Amethyst", "light", "#f5f3ff", "#e9d5ff", "rgba(255,255,255,0.7)", "#1f0a3d", "#54456e", "#7e22ce", "#c026d3", "rgba(126,34,206,0.16)"),
  t("champagne", "Champagne Gold", "light", "#fffbeb", "#fef3c7", "rgba(255,255,255,0.72)", "#2b1d05", "#6b5a3a", "#a16207", "#d97706", "rgba(161,98,7,0.16)"),
  t("peach", "Sunset Peach", "light", "#fff7ed", "#ffedd5", "rgba(255,255,255,0.72)", "#2f1406", "#6e4f3f", "#c2410c", "#e11d48", "rgba(194,65,12,0.16)"),
  t("midnight", "Midnight Intelligence", "dark", "#0f172a", "#1e1b4b", "rgba(30,41,59,0.66)", "#f1f5f9", "#a5b4cb", "#fbbf24", "#f97316", "rgba(241,245,249,0.1)"),
  t("graphite", "Graphite Dark", "dark", "#111113", "#1c1c20", "rgba(39,39,42,0.7)", "#f4f4f5", "#a1a1aa", "#f97316", "#a3e635", "rgba(244,244,245,0.1)"),
  t("custom", "Custom Corporate Theme", "light", "#f8fafc", "#f1f5f9", "rgba(255,255,255,0.8)", "#0f172a", "#475569", "#e0452b", "#0f172a", "rgba(15,23,42,0.1)"),
];

export const DEFAULT_THEME = "pearl";

export interface UserPreferences {
  theme: string;
  colorMode: "light" | "dark" | "system";
  accent?: string;
  density: "comfortable" | "compact";
  animation: "full" | "subtle" | "off";
  highContrast: boolean;
  experience: "beginner" | "guided" | "quick" | "advanced";
  fontScale: number;
}

export const DEFAULT_PREFERENCES: UserPreferences = {
  theme: DEFAULT_THEME, colorMode: "light", density: "comfortable", animation: "full", highContrast: false, experience: "guided", fontScale: 1,
};

export function sanitizePreferences(input: Partial<UserPreferences>): UserPreferences {
  const p = { ...DEFAULT_PREFERENCES };
  if (input.theme && THEMES.some((th) => th.key === input.theme)) p.theme = input.theme;
  if (input.colorMode && ["light", "dark", "system"].includes(input.colorMode)) p.colorMode = input.colorMode;
  if (input.accent && /^#[0-9a-fA-F]{6}$/.test(input.accent)) p.accent = input.accent;
  if (input.density && ["comfortable", "compact"].includes(input.density)) p.density = input.density;
  if (input.animation && ["full", "subtle", "off"].includes(input.animation)) p.animation = input.animation;
  if (typeof input.highContrast === "boolean") p.highContrast = input.highContrast;
  if (input.experience && ["beginner", "guided", "quick", "advanced"].includes(input.experience)) p.experience = input.experience;
  if (typeof input.fontScale === "number" && input.fontScale >= 0.85 && input.fontScale <= 1.3) p.fontScale = input.fontScale;
  return p;
}
