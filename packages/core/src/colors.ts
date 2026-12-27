/** Small colour helpers shared by the e-mail designs, the application themes and the festival themes. Hex colours only. */
import { contrastRatio } from "./themes";

export const isHex = (v: unknown): v is string => typeof v === "string" && /^#[0-9a-f]{6}$/i.test(v);
const parts = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const join = (c: number[]) => `#${c.map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, "0")).join("")}`;
/** `amount` 0 keeps the first colour, 1 gives the second. */
export function mixHex(a: string, b: string, amount: number): string {
  const x = parts(a), y = parts(b);
  return join(x.map((v, i) => v + (y[i] - v) * amount));
}
/** Moves a colour towards black or white until it can be read on the background. */
export function readableOn(color: string, background: string, min = 4.5): string {
  const towards = contrastRatio("#ffffff", background) > contrastRatio("#000000", background) ? "#ffffff" : "#000000";
  let c = color;
  for (let i = 0; i < 40 && contrastRatio(c, background) < min; i++) c = mixHex(c, towards, 0.07);
  return c;
}
/** Darkens a colour until white text can be read on it. */
export function underWhite(color: string, min = 4.6): string {
  let c = color;
  for (let i = 0; i < 40 && contrastRatio("#ffffff", c) < min; i++) c = mixHex(c, "#000000", 0.06);
  return c;
}
/** Turns the hue, for a second colour that belongs to the first one. */
export function turnHue(color: string, degrees: number): string {
  const [r, g, b] = parts(color).map((v) => v / 255);
  const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min, l = (max + min) / 2;
  if (!d) return color;
  const s = d / (1 - Math.abs(2 * l - 1));
  const h = ((max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4) * 60 + degrees + 360) % 360;
  const k = (n: number) => (n + h / 30) % 12, a = s * Math.min(l, 1 - l);
  return join([0, 8, 4].map((n) => 255 * (l - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1)))));
}
