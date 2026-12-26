import { EFFECT_PLACES, SIGNATURE, cleanEffects, type EffectSettings } from "@sampbidx/core";

/** What people below Super Admin may do in the studio. */
export const RIGHTS = {
  view: "See templates and designs", use: "Use templates in e-mails and documents", createPersonal: "Create personal templates", editAssigned: "Change templates assigned to them", testSend: "Send test e-mails",
  customizeFields: "Fill in and adjust the permitted fields", personalTheme: "Choose a personal theme", personalSignature: "Personalise the standard signature",
} as const;
export type Right = keyof typeof RIGHTS;
export type Rights = Record<Right, boolean>;
export type ThemeMode = "ORG" | "WORKSPACE" | "PERSONAL";
export interface DesignData {
  theme: { mode: ThemeMode; org: string; teams: Record<string, string>; /** Themes people may choose; null means every published one */ approved: string[] | null };
  effects: EffectSettings;
  seasonal: {
    on: boolean; /** AUTO follows the calendar, MANUAL shows one event until it is ended */ mode: "AUTO" | "MANUAL"; /** The calendar goes on after an event that was started by hand */ follow: boolean; manualEventId: string | null; manualUntil: string | null; /** Colours stay, moving effects stop */ effects: boolean; regions: string[]; timezone: string;
  };
  rights: { admin: Rights; member: Rights };
  /** Default template per business activity */
  defaults: Record<string, string>;
  /** E-mail designs people below Super Admin may use; null means all */
  designs: string[] | null;
  defaultDesign: string;
}
const all = (v: boolean): Rights => Object.fromEntries(Object.keys(RIGHTS).map((k) => [k, v])) as Rights;
export const isZone = (v: unknown): v is string => { try { new Intl.DateTimeFormat("en", { timeZone: String(v) }); return typeof v === "string" && v.length > 0; } catch { return false; } };

/** Nothing changes by itself: people keep their own appearance and no event is shown until a Super Admin switches it on. */
export function cleanDesign(input: unknown): DesignData {
  const i = (input ?? {}) as { [K in keyof DesignData]?: Partial<DesignData[K]> }; const t = i.theme ?? {}, s = i.seasonal ?? {}, r = i.rights ?? {};
  const rights = (v: unknown, base: Rights): Rights => Object.fromEntries(Object.keys(RIGHTS).map((k) => { const x = (v as Record<string, unknown> | undefined)?.[k]; return [k, typeof x === "boolean" ? x : base[k as Right]]; })) as Rights;
  const map = (v: unknown) => Object.fromEntries(Object.entries((v ?? {}) as object).filter((e): e is [string, string] => typeof e[1] === "string" && !!e[1]).slice(0, 500));
  const list = (v: unknown, n: number) => (Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === "string"))].slice(0, n) : null);
  return {
    theme: { mode: t.mode === "ORG" || t.mode === "WORKSPACE" ? t.mode : "PERSONAL", org: typeof t.org === "string" && t.org ? t.org : SIGNATURE, teams: map(t.teams), approved: list(t.approved, 200) },
    effects: cleanEffects(i.effects),
    seasonal: { on: s.on === true, mode: s.mode === "MANUAL" ? "MANUAL" : "AUTO", follow: s.follow === true, manualEventId: typeof s.manualEventId === "string" ? s.manualEventId : null, manualUntil: typeof s.manualUntil === "string" ? s.manualUntil : null, effects: s.effects !== false, regions: list(s.regions, 40) ?? [], timezone: isZone(s.timezone) ? s.timezone : "UTC" },
    rights: { admin: rights(r.admin, all(true)), member: rights(r.member, { ...all(true), createPersonal: false, testSend: false }) },
    defaults: map(i.defaults), designs: list(i.designs, 40), defaultDesign: typeof i.defaultDesign === "string" ? i.defaultDesign : "corporate",
  };
}
export const PLACES = Object.keys(EFFECT_PLACES);
