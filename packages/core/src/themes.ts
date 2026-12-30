import { WELCOME_MODES, type WelcomeMode } from "./welcome";
import { sanitizeMenuArrangement, type MenuArrangement } from "./menuArrange";
/**
 * Appearance system: colour mode + palette + optional custom colours.
 * Each workspace keeps its own signature layout; palettes recolour it.
 */
export type ColorMode = "light" | "dark" | "system";

export interface Palette { key: string; name: string; accent: string; accent2: string; accent3: string; suggestedMode?: "light" | "dark" }

export const PALETTES: Palette[] = [
  { key: "signature", name: "SampBidX signature", accent: "", accent2: "", accent3: "" },
  { key: "ocean", name: "Ocean Blue", accent: "#0369a1", accent2: "#06b6d4", accent3: "#6366f1" },
  { key: "royal", name: "Purple", accent: "#7e22ce", accent2: "#db2777", accent3: "#0ea5e9" },
  { key: "emerald", name: "Emerald Green", accent: "#047857", accent2: "#10b981", accent3: "#f59e0b" },
  { key: "midnight", name: "Midnight Black", accent: "#e2e8f0", accent2: "#64748b", accent3: "#38bdf8", suggestedMode: "dark" },
  { key: "sunset", name: "Orange", accent: "#ea580c", accent2: "#f59e0b", accent3: "#e11d48" },
  { key: "crimson", name: "Red", accent: "#be123c", accent2: "#f43f5e", accent3: "#f97316" },
  { key: "teal", name: "Teal", accent: "#0f766e", accent2: "#14b8a6", accent3: "#8b5cf6" },
  { key: "graphite", name: "Graphite Grey", accent: "#52525b", accent2: "#a1a1aa", accent3: "#f97316", suggestedMode: "dark" },
  { key: "indigo", name: "Modern Indigo", accent: "#4f46e5", accent2: "#8b5cf6", accent3: "#06b6d4" },
  { key: "royalblue", name: "Royal Blue", accent: "#1d4ed8", accent2: "#3b82f6", accent3: "#f59e0b" },
  { key: "midnightblue", name: "Midnight Blue", accent: "#60a5fa", accent2: "#1e3a8a", accent3: "#a78bfa", suggestedMode: "dark" },
  { key: "violet", name: "Violet", accent: "#6d28d9", accent2: "#a78bfa", accent3: "#f472b6" },
  { key: "rose", name: "Rose", accent: "#be185d", accent2: "#fb7185", accent3: "#f59e0b" },
  { key: "cyan", name: "Cyan", accent: "#0e7490", accent2: "#22d3ee", accent3: "#6366f1" },
  { key: "white", name: "Minimal White", accent: "#18181b", accent2: "#a1a1aa", accent3: "#2563eb", suggestedMode: "light" },
  { key: "black", name: "Premium Black", accent: "#fbbf24", accent2: "#27272a", accent3: "#f5f5f4", suggestedMode: "dark" },
  { key: "aurora", name: "Aurora gradient", accent: "#7c3aed", accent2: "#06b6d4", accent3: "#10b981" },
  { key: "sunrise", name: "Sunrise gradient", accent: "#e11d48", accent2: "#f97316", accent3: "#facc15" },
  { key: "oceanic", name: "Deep ocean gradient", accent: "#1e40af", accent2: "#0891b2", accent3: "#14b8a6" },
  { key: "candy", name: "Candy gradient", accent: "#c026d3", accent2: "#f472b6", accent3: "#38bdf8" },
  { key: "custom", name: "Custom theme", accent: "", accent2: "", accent3: "" },
];

/** Kept for older callers: palette list in the old shape. */
export const THEMES = PALETTES.map((p) => ({ key: p.key, name: p.name }));
export const DEFAULT_THEME = "signature";

export const CUSTOM_COLOR_KEYS = ["primary", "secondary", "accent", "background", "sidebar", "header", "button", "text", "border"] as const;
export type CustomColorKey = (typeof CUSTOM_COLOR_KEYS)[number];
export type CustomColors = Partial<Record<CustomColorKey, string>>;

export const LANGUAGES = [
  { code: "en", name: "English", native: "English", dir: "ltr" },
  { code: "hi", name: "Hindi", native: "हिन्दी", dir: "ltr" },
  { code: "fr", name: "French", native: "Français", dir: "ltr" },
  { code: "es", name: "Spanish", native: "Español", dir: "ltr" },
  { code: "ar", name: "Arabic", native: "العربية", dir: "rtl" },
  { code: "de", name: "German", native: "Deutsch", dir: "ltr" },
] as const;
export type LanguageCode = (typeof LANGUAGES)[number]["code"];

export const NOTIFICATION_CATEGORIES = [
  "rfq_received", "rfq_assigned", "deadline", "bid_status", "approval", "chat_message", "support_message",
  "client_onboarding", "vendor_onboarding", "integration_failure", "smtp_failure", "project_update", "payment_update", "performance", "partner_class", "company", "feedback", "notes", "captures", "announcement",
] as const;
export type NotificationCategory = (typeof NOTIFICATION_CATEGORIES)[number];

export interface QuietHours { enabled: boolean; start: string; end: string; timeZone: string; allowUrgent: boolean }
export interface NotificationPrefs { inApp: boolean; email: boolean; sound: boolean; frequency: "instant" | "daily"; muted: NotificationCategory[]; quiet: QuietHours }

export const DASHBOARD_ARRANGEMENTS = ["signature", "columns", "focus"] as const;
export type DashboardArrangement = (typeof DASHBOARD_ARRANGEMENTS)[number];
export const WIDGET_SPANS = ["third", "half", "wide", "full"] as const;
export type WidgetSpan = (typeof WIDGET_SPANS)[number];
export interface DashboardLayout { order: string[]; hidden: string[]; arrangement?: DashboardArrangement; spans?: Record<string, WidgetSpan> }

export interface UserPreferences {
  theme: string;
  colorMode: ColorMode;
  accent?: string;
  custom?: CustomColors;
  language: LanguageCode;
  notifications: NotificationPrefs;
  /** Saved main dashboard per role: order, hidden widgets, own widths and the chosen arrangement. It never gives a right. */
  dashboard?: Record<string, DashboardLayout>;
  density: "comfortable" | "compact";
  animation: "full" | "subtle" | "off";
  highContrast: boolean;
  experience: "beginner" | "guided" | "quick" | "advanced";
  fontScale: number;
  /** Own choice for the welcome after signing in; missing means the one of the Console */
  welcome?: WelcomeMode;
  /** Own order of the menu; missing means the usual one */
  menu?: MenuArrangement;
}

export const DEFAULT_QUIET_HOURS: QuietHours = { enabled: false, start: "21:00", end: "08:00", timeZone: "UTC", allowUrgent: true };
export const DEFAULT_NOTIFICATION_PREFS: NotificationPrefs = { inApp: true, email: false, sound: true, frequency: "instant", muted: [], quiet: DEFAULT_QUIET_HOURS };
export const DEFAULT_PREFERENCES: UserPreferences = {
  theme: DEFAULT_THEME, colorMode: "system", language: "en", notifications: DEFAULT_NOTIFICATION_PREFS,
  density: "comfortable", animation: "full", highContrast: false, experience: "guided", fontScale: 1,
};

const HEX = /^#[0-9a-fA-F]{6}$/;

/** WCAG relative luminance and contrast ratio, used to keep custom themes readable. */
export function luminance(hex: string) {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}
export function contrastRatio(a: string, b: string) {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}
/** Black or white, whichever reads better on the given colour. */
export const inkFor = (hex: string) => (contrastRatio(hex, "#ffffff") >= contrastRatio(hex, "#111111") ? "#ffffff" : "#111111");

const validTimeZone = (tz: string) => { try { new Intl.DateTimeFormat("en", { timeZone: tz }); return tz.length < 60; } catch { return false; } };

/** True when `now` falls inside the person's quiet hours (handles windows that cross midnight). */
export function inQuietHours(q: QuietHours, now = new Date()): boolean {
  if (!q.enabled) return false;
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone: q.timeZone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(now);
  const hm = Number(parts.find((p) => p.type === "hour")!.value) * 60 + Number(parts.find((p) => p.type === "minute")!.value);
  const m = (s: string) => Number(s.slice(0, 2)) * 60 + Number(s.slice(3));
  const a = m(q.start), b = m(q.end);
  return a === b ? false : a < b ? hm >= a && hm < b : hm >= a || hm < b;
}

export function sanitizePreferences(input: Partial<UserPreferences>): UserPreferences {
  const p: UserPreferences = { ...DEFAULT_PREFERENCES, notifications: { ...DEFAULT_NOTIFICATION_PREFS, quiet: { ...DEFAULT_QUIET_HOURS } } };
  if (input.theme && PALETTES.some((th) => th.key === input.theme)) p.theme = input.theme;
  if (input.colorMode && ["light", "dark", "system"].includes(input.colorMode)) p.colorMode = input.colorMode;
  if (input.accent && HEX.test(input.accent)) p.accent = input.accent;
  if (input.custom && typeof input.custom === "object") {
    const c: CustomColors = {};
    for (const k of CUSTOM_COLOR_KEYS) { const v = (input.custom as Record<string, unknown>)[k]; if (typeof v === "string" && HEX.test(v)) c[k] = v; }
    p.custom = c;
  }
  if (input.language && LANGUAGES.some((l) => l.code === input.language)) p.language = input.language;
  const n = input.notifications as Partial<NotificationPrefs> | undefined;
  if (n && typeof n === "object") {
    if (typeof n.inApp === "boolean") p.notifications.inApp = n.inApp;
    if (typeof n.email === "boolean") p.notifications.email = n.email;
    if (typeof n.sound === "boolean") p.notifications.sound = n.sound;
    if (n.frequency === "instant" || n.frequency === "daily") p.notifications.frequency = n.frequency;
    const q = n.quiet as Partial<QuietHours> | undefined;
    if (q && typeof q === "object") {
      const HM = /^([01]\d|2[0-3]):[0-5]\d$/;
      if (typeof q.enabled === "boolean") p.notifications.quiet.enabled = q.enabled;
      if (typeof q.allowUrgent === "boolean") p.notifications.quiet.allowUrgent = q.allowUrgent;
      if (typeof q.start === "string" && HM.test(q.start)) p.notifications.quiet.start = q.start;
      if (typeof q.end === "string" && HM.test(q.end)) p.notifications.quiet.end = q.end;
      if (typeof q.timeZone === "string" && validTimeZone(q.timeZone)) p.notifications.quiet.timeZone = q.timeZone;
    }
    if (Array.isArray(n.muted)) p.notifications.muted = n.muted.filter((m): m is NotificationCategory => (NOTIFICATION_CATEGORIES as readonly string[]).includes(m as string));
  }
  const dl = (input as { dashboard?: unknown }).dashboard;
  if (dl && typeof dl === "object") {
    const clean: Record<string, DashboardLayout> = {};
    for (const [lvl, v] of Object.entries(dl as Record<string, { order?: unknown; hidden?: unknown; arrangement?: unknown; spans?: unknown }>).slice(0, 4)) {
      if (!["super", "admin", "member", "console"].includes(lvl) || !v || typeof v !== "object") continue;
      const ids = (x: unknown) => (Array.isArray(x) ? x.filter((i): i is string => typeof i === "string" && /^[a-z0-9_-]{1,40}$/.test(i)).slice(0, 40) : []);
      clean[lvl] = { order: ids(v.order), hidden: ids(v.hidden) };
      if (v.arrangement !== "signature" && (DASHBOARD_ARRANGEMENTS as readonly unknown[]).includes(v.arrangement)) clean[lvl].arrangement = v.arrangement as DashboardArrangement;
      const spans = v.spans && typeof v.spans === "object" ? Object.entries(v.spans).filter(([k, x]) => /^[a-z0-9_-]{1,40}$/.test(k) && (WIDGET_SPANS as readonly unknown[]).includes(x)).slice(0, 40) : [];
      if (spans.length) clean[lvl].spans = Object.fromEntries(spans) as Record<string, WidgetSpan>;
    }
    p.dashboard = clean;
  }
  if (input.density && ["comfortable", "compact"].includes(input.density)) p.density = input.density;
  if (input.animation && ["full", "subtle", "off"].includes(input.animation)) p.animation = input.animation;
  if (typeof input.highContrast === "boolean") p.highContrast = input.highContrast;
  if (input.experience && ["beginner", "guided", "quick", "advanced"].includes(input.experience)) p.experience = input.experience;
  if (input.welcome && (WELCOME_MODES as readonly string[]).includes(input.welcome)) p.welcome = input.welcome;
  const menu = sanitizeMenuArrangement((input as { menu?: unknown }).menu); if (menu) p.menu = menu;
  if (typeof input.fontScale === "number" && input.fontScale >= 0.85 && input.fontScale <= 1.3) p.fontScale = input.fontScale;
  return p;
}

/** Platform-wide appearance policy set by the Console. */
export interface AppearancePolicy { allowCustomization: boolean; allowCustomTheme: boolean; palettes: string[]; languages: LanguageCode[]; defaultLanguage: LanguageCode }
export const DEFAULT_APPEARANCE_POLICY: AppearancePolicy = { allowCustomization: true, allowCustomTheme: true, palettes: PALETTES.map((p) => p.key), languages: LANGUAGES.map((l) => l.code), defaultLanguage: "en" };
export function sanitizePolicy(input: Partial<AppearancePolicy> | undefined): AppearancePolicy {
  const p = { ...DEFAULT_APPEARANCE_POLICY };
  if (!input) return p;
  if (typeof input.allowCustomization === "boolean") p.allowCustomization = input.allowCustomization;
  if (typeof input.allowCustomTheme === "boolean") p.allowCustomTheme = input.allowCustomTheme;
  if (Array.isArray(input.palettes)) p.palettes = ["signature", ...input.palettes.filter((k) => k !== "signature" && PALETTES.some((x) => x.key === k))];
  if (Array.isArray(input.languages)) { const l = input.languages.filter((c) => LANGUAGES.some((x) => x.code === c)) as LanguageCode[]; p.languages = l.length ? l : ["en"]; }
  if (input.defaultLanguage && p.languages.includes(input.defaultLanguage)) p.defaultLanguage = input.defaultLanguage;
  return p;
}
