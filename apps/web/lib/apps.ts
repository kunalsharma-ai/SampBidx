import { noteAppName } from "@sampbidx/core";

/** The applications of the Sampledge family, with their official artwork in public/apps. See docs/APP-LOGOS.md. */
export const SAMP_APPS = ["sampforce", "sampbidx", "samptrek", "sampconnect", "sampcrew", "sampcode", "sampaudience", "talk2tax"] as const;
export type SampApp = (typeof SAMP_APPS)[number];
export interface AppBrand {
  name: string;
  /** Two colours taken from the artwork, for the light around it */
  glow: [string, string];
  icon: string; iconStill: string;
  /** Width divided by height of the full logo. Without one, the logo is a sign only and the name is written beside it. */
  aspect?: number;
}
const brand = (key: SampApp, name: string, glow: [string, string], width: number): AppBrand => ({ name, glow, icon: `/apps/${key}.svg`, iconStill: `/apps/${key}/icon.png`, aspect: width / 384 });
export const APP_BRANDS: Record<SampApp, AppBrand> = {
  sampforce: brand("sampforce", "SampForce", ["#ffc857", "#e02424"], 1422),
  sampbidx: brand("sampbidx", "SampBidx", ["#fcd34d", "#e11d48"], 1518),
  samptrek: brand("samptrek", "SampTrek", ["#f15bb5", "#9b5de5"], 1434),
  // The SampConnect logo is a sign without the name, one file for light and dark
  sampconnect: { ...brand("sampconnect", "SampConnect", ["#f5b83d", "#0f6b4f"], 384), aspect: undefined },
  sampcrew: brand("sampcrew", "SampCrew", ["#fb7185", "#8b5cf6"], 1458),
  sampcode: brand("sampcode", "SampCode", ["#22d3ee", "#a855f7"], 1416),
  sampaudience: brand("sampaudience", "SampAudience", ["#5eead4", "#0f766e"], 1634),
  talk2tax: brand("talk2tax", "Talk2Tax", ["#5eead4", "#1d4ed8"], 1404),
};
/** The application a key, a name or a menu entry speaks of: "SAMPFORCE", "sampforce", "Won bids in SampTrek". */
export function sampApp(text: string | null | undefined): SampApp | null {
  const v = (text ?? "").toLowerCase();
  return SAMP_APPS.find((k) => v.includes(k)) ?? null;
}
/** The application a notification comes from, when it comes from one. The same rule picks the logo in its e-mail. */
export const noteApp = (n: { type: string; params: Record<string, unknown> }) => sampApp(noteAppName(n.type, n.params));
