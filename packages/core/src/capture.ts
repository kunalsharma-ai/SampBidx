/** Capture & Record: rules shared by the server and the browser. */

export type CaptureKind = "IMAGE" | "VIDEO";

/** Files travel in parts, so a lost connection repeats one part and the server never holds a whole recording in memory. */
export const CAPTURE_PART = 3 * 1024 * 1024;
export const CAPTURE_IMAGE_MB = 30;
export const CAPTURE_FOLDERS_MAX = 100;
export const CAPTURE_TAGS_MAX = 20;
export const CAPTURE_NOTES_MAX = 100;
export const CAPTURE_LINK_ITEMS = 30;
export const CAPTURE_COLOURS = ["blue", "violet", "pink", "orange", "green", "teal", "grey"] as const;

export const CAPTURE_TYPES: Record<string, { kind: CaptureKind; ext: string }> = {
  "image/png": { kind: "IMAGE", ext: "png" }, "image/jpeg": { kind: "IMAGE", ext: "jpg" }, "image/webp": { kind: "IMAGE", ext: "webp" }, "image/gif": { kind: "IMAGE", ext: "gif" },
  "video/webm": { kind: "VIDEO", ext: "webm" }, "video/mp4": { kind: "VIDEO", ext: "mp4" },
};
/** What a file really is, from its first bytes. */
export function captureType(b: Uint8Array): string | null {
  const at = (i: number, s: string) => [...s].every((c, n) => b[i + n] === c.charCodeAt(0));
  if (b[0] === 0x89 && at(1, "PNG")) return "image/png"; if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg"; if (at(0, "GIF8")) return "image/gif";
  if (at(0, "RIFF") && at(8, "WEBP")) return "image/webp"; if (b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) return "video/webm"; if (at(4, "ftyp")) return "video/mp4"; return null;
}

/** Set by the Console Admin for everyone. */
export interface CaptureRules { maxMinutes: number; maxVideoMb: number; personGb: number; linkDays: number; linkMaxDays: number; publicLinks: boolean; needPassword: boolean }
export const CAPTURE_RULES: CaptureRules = { maxMinutes: 30, maxVideoMb: 300, personGb: 2, linkDays: 14, linkMaxDays: 90, publicLinks: true, needPassword: false };
const within = (v: unknown, lo: number, hi: number, or: number) => (typeof v === "number" && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : or);
export function captureRules(d: unknown): CaptureRules {
  const x = (d ?? {}) as Partial<CaptureRules>, o = CAPTURE_RULES; const linkMaxDays = Math.round(within(x.linkMaxDays, 1, 365, o.linkMaxDays));
  return { maxMinutes: Math.round(within(x.maxMinutes, 1, 180, o.maxMinutes)), maxVideoMb: Math.round(within(x.maxVideoMb, 10, 1000, o.maxVideoMb)), personGb: within(x.personGb, 0.1, 100, o.personGb), linkMaxDays, linkDays: Math.min(linkMaxDays, Math.round(within(x.linkDays, 1, 365, o.linkDays))), publicLinks: x.publicLinks !== false, needPassword: x.needPassword === true };
}

/** A person's own choices. */
export const CAPTURE_KEYS = { menu: "Alt+Shift+S", area: "Alt+S", fullpage: "Alt+Shift+F", visible: "Alt+Shift+V", record: "Alt+R", history: "Alt+Shift+H" } as const;
export type CaptureKey = keyof typeof CAPTURE_KEYS;
/** Used by other parts of the application or by every browser. */
const TAKEN = ["Alt+C", "Alt+N", "Ctrl+Alt+N", "Ctrl+K", "Ctrl+S", "Alt+D", "Alt+F", "Alt+E"];
export interface CaptureSettings {
  after: "editor" | "copy" | "download"; delay: 0 | 3 | 5 | 10; format: "png" | "jpeg" | "webp"; fileName: string; keys: Record<CaptureKey, string>;
  quality: 720 | 1080 | 1440 | 2160; fps: 15 | 24 | 30 | 60; countdown: 0 | 3 | 5; clicks: boolean; watermark: string;
  /** Often used sizes, and looks of the drawing tools */
  sizes: { name: string; w: number; h: number }[]; styles: { name: string; color: string; width: number; fill: boolean; font: number }[];
}
export const CAPTURE_SETTINGS: CaptureSettings = { after: "editor", delay: 0, format: "png", fileName: "SAMpbidx_{type}_{date}_{time}", keys: { ...CAPTURE_KEYS }, quality: 1080, fps: 30, countdown: 3, clicks: true, watermark: "", sizes: [], styles: [] };
const pick = <T>(v: unknown, of: readonly T[], or: T) => (of.includes(v as T) ? (v as T) : or);
const KEY = /^(Ctrl\+)?(Alt\+)?(Shift\+)?([A-Z0-9]|F[2-9]|F1[0-2])$/;
/** What speaks against a shortcut, or null. */
export function captureKeyProblem(k: string, others: string[] = []): string | null {
  if (!k) return null; if (!KEY.test(k) || !/(Ctrl|Alt)\+/.test(k)) return "Use Ctrl or Alt together with a letter or number"; if (TAKEN.includes(k)) return "This shortcut is already used by the application or the browser"; return others.includes(k) ? "This shortcut is used twice" : null;
}
export function captureSettings(d: unknown): CaptureSettings {
  const x = (d ?? {}) as Partial<CaptureSettings>, o = CAPTURE_SETTINGS, keys = {} as Record<CaptureKey, string>, used: string[] = [];
  for (const k of Object.keys(CAPTURE_KEYS) as CaptureKey[]) { const v = x.keys?.[k]; keys[k] = typeof v === "string" && !captureKeyProblem(v, used) ? v : used.includes(CAPTURE_KEYS[k]) ? "" : CAPTURE_KEYS[k]; if (keys[k]) used.push(keys[k]); }
  const list = <T>(v: unknown, f: (y: Record<string, unknown>) => T | null) => (Array.isArray(v) ? v.slice(0, 20).map((y) => (y && typeof y === "object" ? f(y as Record<string, unknown>) : null)).filter((y): y is NonNullable<typeof y> => y !== null) : []);
  const words = (v: unknown, n: number, or = "") => (typeof v === "string" ? v.trim().slice(0, n) : or);
  return {
    after: pick(x.after, ["editor", "copy", "download"] as const, o.after), delay: pick(x.delay, [0, 3, 5, 10] as const, o.delay), format: pick(x.format, ["png", "jpeg", "webp"] as const, o.format), fileName: words(x.fileName, 120) || o.fileName, keys,
    quality: pick(x.quality, [720, 1080, 1440, 2160] as const, o.quality), fps: pick(x.fps, [15, 24, 30, 60] as const, o.fps), countdown: pick(x.countdown, [0, 3, 5] as const, o.countdown), clicks: x.clicks !== false, watermark: words(x.watermark, 80),
    sizes: list(x.sizes, (y) => ({ name: words(y.name, 40) || "Size", w: Math.round(within(y.w, 20, 7680, 1280)), h: Math.round(within(y.h, 20, 7680, 720)) })),
    styles: list(x.styles, (y) => (/^#[0-9a-f]{6}$/i.test(String(y.color)) ? { name: words(y.name, 40) || "Style", color: String(y.color), width: within(y.width, 1, 40, 4), fill: y.fill === true, font: within(y.font, 8, 160, 22) } : null)),
  };
}

/** SAMpbidx_Screenshot_2026-12-30_16-21-38, or what the person made of it. */
export function captureName(pattern: string, kind: CaptureKind, at: Date, page = ""): string {
  const p = (n: number) => String(n).padStart(2, "0"); const v: Record<string, string> = { type: kind === "VIDEO" ? "Recording" : "Screenshot", date: `${at.getFullYear()}-${p(at.getMonth() + 1)}-${p(at.getDate())}`, time: `${p(at.getHours())}-${p(at.getMinutes())}-${p(at.getSeconds())}`, page };
  return pattern.replace(/\{(type|date|time|page)\}/g, (_, k: string) => v[k]).replace(/[\\/:*?"<>|\u0000-\u001f]/g, " ").replace(/\s+/g, " ").replace(/^[\s._-]+|[\s._-]+$/g, "").slice(0, 150) || `SAMpbidx_${v.type}_${v.date}_${v.time}`;
}

export type SensitiveKind = "email" | "phone" | "money" | "card" | "account" | "secret";
export const SENSITIVE: Record<SensitiveKind, string> = { email: "E-mail addresses", phone: "Phone numbers", money: "Prices and amounts", card: "Card numbers", account: "Bank and tax numbers", secret: "Keys and passwords" };
const CUR = "(?:US\\$|A\\$|C\\$|S\\$|[$€£¥₹₩₽฿₫₪]|\\b(?:USD|EUR|GBP|INR|AED|SAR|JPY|CNY|AUD|CAD|SGD|CHF|ZAR|BRL|MXN|HKD|SEK|NOK|DKK|PLN|TRY|THB|IDR|MYR|PHP|VND|KRW|Rs\\.?)\\b)", NUM = "\\d[\\d.,'\\u00a0\\u202f]*(?:\\s?(?:k|m|bn|lakh|crore)\\b)?";
const luhn = (s: string) => { const d = s.replace(/\D/g, ""); let sum = 0; for (let i = 0; i < d.length; i++) { let n = +d[d.length - 1 - i]; if (i % 2) { n *= 2; if (n > 9) n -= 9; } sum += n; } return d.length >= 13 && d.length <= 19 && sum % 10 === 0; };
const FIND: [SensitiveKind, RegExp, ((s: string) => boolean)?][] = [
  ["email", /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g],
  ["secret", /\b(?:sk|pk|rk|key|tok|ghp|xox[bp])[-_][A-Za-z0-9_-]{12,}\b|(?<=\b(?:password|passcode|secret|api key)\s*[:=]\s*)\S{4,}/gi],
  ["card", /\b(?:\d[ -]?){13,19}\b/g, luhn],
  ["account", /\b[A-Z]{2}\d{2}(?: ?[A-Z0-9]{4}){3,7}(?: ?[A-Z0-9]{1,3})?\b|\b\d{2}[A-Z]{5}\d{4}[A-Z][A-Z0-9]Z[A-Z0-9]\b|\b[A-Z]{5}\d{4}[A-Z]\b/g],
  ["money", new RegExp(`${CUR}\\s?-?${NUM}|\\b${NUM}\\s?${CUR}`, "gi")],
  ["phone", /(?<![\w.,-])\+?\(?\d{1,4}\)?(?:[ .-]?\(?\d{2,5}\)?){2,4}(?![\w,]|[.-]\d)/g, (s) => { const n = s.replace(/\D/g, "").length; return n >= 8 && n <= 15 && (s.startsWith("+") || (/[ ()-]/.test(s) && !/^\d{4}-\d{2}-\d{2}/.test(s) && !/^\d{1,2}[.-]\d{1,2}[.-]\d{4}/.test(s))); }],
];
/** Places in a text that a person may want to hide. Only a suggestion: nothing is hidden before the person agrees. */
export function sensitiveParts(text: string): { kind: SensitiveKind; from: number; to: number; text: string }[] {
  const out: { kind: SensitiveKind; from: number; to: number; text: string }[] = [];
  for (const [kind, re, ok] of FIND) for (const m of text.matchAll(re)) { const s = m[0].trimEnd(), from = m.index, to = from + s.length; if (s && (!ok || ok(s)) && !out.some((o) => from < o.to && to > o.from)) out.push({ kind, from, to, text: s }); }
  return out.sort((a, b) => a.from - b.from);
}

export interface Piece { from: number; to: number }
/** What is left of a recording after parts were cut out, in seconds. */
export function keptPieces(length: number, cuts: Piece[]): Piece[] {
  const c = cuts.map((x) => ({ from: Math.max(0, Math.min(x.from, x.to)), to: Math.min(length, Math.max(x.from, x.to)) })).filter((x) => x.to - x.from > 0.001).sort((a, b) => a.from - b.from); const out: Piece[] = []; let at = 0;
  for (const x of c) { if (x.from - at > 0.05) out.push({ from: at, to: x.from }); at = Math.max(at, x.to); }
  if (length - at > 0.05) out.push({ from: at, to: length }); return out;
}
/** Where a moment of the original is in the shortened recording, or null when it was cut out. */
export function movedTime(t: number, kept: Piece[]): number | null { let sum = 0; for (const p of kept) { if (t < p.from) return null; if (t <= p.to) return sum + t - p.from; sum += p.to - p.from; } return null; }
export interface TimeNote { at: number; text: string }
export const clock = (s: number) => { const t = Math.max(0, Math.floor(s)), h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60); return `${h ? `${h}:${String(m).padStart(2, "0")}` : m}:${String(t % 60).padStart(2, "0")}`; };
