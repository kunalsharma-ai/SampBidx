/**
 * Festival and occasion themes with their calendar. A festival is a layer over the organisation's theme: it is worked out
 * for the moment somebody looks, so the normal theme is never changed and is back by itself when the festival ends.
 *
 * Dates that move with the moon are only stored for years with a published calendar. For other years the organisation enters
 * the date; without one the event is not switched on.
 */
import { isHex, mixHex, underWhite } from "./colors";
import type { EffectKey } from "./appThemes";
import { localParts, zonedTime } from "./scheduling";

export const EVENT_CATEGORIES = { ORGANISATION: "Organisation event", NATIONAL: "National event", REGIONAL: "Regional event", INTERNATIONAL: "International event" } as const;
export type EventCategory = keyof typeof EVENT_CATEGORIES;
/** Which event wins when two fall together. Changeable for every event. */
export const EVENT_PRIORITY: Record<EventCategory, number> = { ORGANISATION: 400, NATIONAL: 300, REGIONAL: 200, INTERNATIONAL: 100 };
export const EVENT_REGIONS: Record<string, string> = { WORLD: "International", IN: "India", IN_NORTH: "India: North", IN_SOUTH: "India: South", IN_EAST: "India: East", IN_WEST: "India: West", GB: "United Kingdom", US: "United States", AE: "United Arab Emirates", DE: "Germany", FR: "France", ES: "Spain" };

export type FestivalArt = "fireworks" | "tree" | "hearts" | "bloom" | "gears" | "leaf" | "pumpkin" | "hands" | "globe" | "shield" | "flag" | "wheel" | "diya" | "powder" | "bow" | "dandiya" | "thread" | "modak" | "flute" | "crescent" | "pot" | "kite" | "boat" | "wheat" | "lamp" | "dhak" | "sun" | "star" | "cake";
export type FestivalRule = { on: [number, number] } | { nth: [month: number, weekday: number, n: number] } | { dates: Record<string, string> };
export interface FestivalLook {
  /** Three colours of the occasion, and the two of its large areas */
  colors: [string, string, string]; stage: [string, string]; art: FestivalArt; effect: EffectKey; pattern: "stars" | "rays" | "dots" | "waves" | "rangoli" | "snow" | "hearts" | "leaves"; greeting: string; line: string;
}
export interface Festival { key: string; name: string; category: Exclude<EventCategory, "ORGANISATION">; region: string; rule: FestivalRule; /** Days before and after the date */ before: number; after: number; /** Depends on the sighting of the moon */ tentative?: boolean; look: FestivalLook }

const f = (key: string, name: string, category: Festival["category"], region: string, rule: FestivalRule, before: number, after: number, colors: FestivalLook["colors"], stage: FestivalLook["stage"], art: FestivalArt, effect: EffectKey, pattern: FestivalLook["pattern"], greeting: string, line: string, more: Partial<Festival> = {}): Festival =>
  ({ key, name, category, region, rule, before, after, look: { colors, stage, art, effect, pattern, greeting, line }, ...more });
const on = (m: number, d: number): FestivalRule => ({ on: [m, d] });
/** From the holiday list of the Government of India for 2027 and published Panchang calendars for New Delhi for 2027 and 2028 (see docs/DESIGN-STUDIO.md). */
const moves = (y2027?: string, y2028?: string): FestivalRule => ({ dates: { ...(y2027 ? { 2027: `2027-${y2027}` } : {}), ...(y2028 ? { 2028: `2028-${y2028}` } : {}) } });

export const FESTIVALS: Festival[] = [
  f("NEW_YEAR", "New Year's Day", "INTERNATIONAL", "WORLD", on(1, 1), 0, 2, ["#d4af37", "#e5e7eb", "#facc15"], ["#0b0b0f", "#2a2313"], "fireworks", "confetti", "stars", "Happy New Year {{year}}", "Fresh pages, new bids and good company."),
  f("VALENTINE", "Valentine's Day", "INTERNATIONAL", "WORLD", on(2, 14), 0, 0, ["#e11d48", "#fb7185", "#fda4af"], ["#4c0519", "#9f1239"], "hearts", "particles", "hearts", "Happy Valentine's Day", "A kind word goes a long way today."),
  f("WOMENS_DAY", "International Women's Day", "INTERNATIONAL", "WORLD", on(3, 8), 0, 0, ["#7e22ce", "#16a34a", "#f0abfc"], ["#3b0764", "#6b21a8"], "bloom", "petals", "leaves", "International Women's Day", "Celebrating the women who move our work forward."),
  f("EARTH_DAY", "Earth Day", "INTERNATIONAL", "WORLD", on(4, 22), 0, 0, ["#15803d", "#0284c7", "#84cc16"], ["#052e2b", "#0c4a6e"], "globe", "background", "waves", "Happy Earth Day", "One planet, many markets."),
  f("LABOUR_DAY", "International Labour Day", "INTERNATIONAL", "WORLD", on(5, 1), 0, 0, ["#b91c1c", "#f59e0b", "#475569"], ["#450a0a", "#7f1d1d"], "gears", "lights", "rays", "Happy Labour Day", "Thank you to everyone who makes the work happen."),
  f("ENVIRONMENT_DAY", "World Environment Day", "INTERNATIONAL", "WORLD", on(6, 5), 0, 0, ["#166534", "#65a30d", "#a3e635"], ["#052e16", "#14532d"], "leaf", "petals", "leaves", "World Environment Day", "Small habits, big forests."),
  f("FRIENDSHIP_DAY", "International Friendship Day", "INTERNATIONAL", "WORLD", on(7, 30), 0, 0, ["#ea580c", "#0891b2", "#facc15"], ["#7c2d12", "#155e75"], "hands", "confetti", "dots", "Happy Friendship Day", "Good colleagues are good friends."),
  f("TOURISM_DAY", "World Tourism Day", "INTERNATIONAL", "WORLD", on(9, 27), 0, 0, ["#0369a1", "#f97316", "#38bdf8"], ["#082f49", "#0e7490"], "boat", "background", "waves", "World Tourism Day", "New places, new perspectives."),
  f("HALLOWEEN", "Halloween", "INTERNATIONAL", "WORLD", on(10, 31), 2, 0, ["#ea580c", "#7e22ce", "#fbbf24"], ["#12061f", "#3b0f4f"], "pumpkin", "lights", "stars", "Happy Halloween", "Nothing scary about these deadlines."),
  f("MENS_DAY", "International Men's Day", "INTERNATIONAL", "WORLD", on(11, 19), 0, 0, ["#1d4ed8", "#0f766e", "#93c5fd"], ["#0b1e4b", "#134e4a"], "shield", "particles", "rays", "International Men's Day", "To health, balance and good role models."),
  f("CHRISTMAS", "Christmas", "INTERNATIONAL", "WORLD", on(12, 25), 5, 1, ["#c1121f", "#15803d", "#e9c46a"], ["#0b3d2e", "#7a0f18"], "tree", "snow", "snow", "Merry Christmas", "Warm wishes to you and your family."),
  f("NEW_YEARS_EVE", "New Year's Eve", "INTERNATIONAL", "WORLD", on(12, 31), 0, 0, ["#c0c0c8", "#d4af37", "#818cf8"], ["#0a0a14", "#1e1b4b"], "star", "lights", "stars", "See you next year", "Thank you for a good year together."),
  f("MAKAR_SANKRANTI", "Makar Sankranti", "REGIONAL", "IN", moves("01-14", "01-15"), 0, 0, ["#ea580c", "#0284c7", "#facc15"], ["#0c4a6e", "#c2410c"], "kite", "background", "rays", "Happy Makar Sankranti", "May your plans fly high."),
  f("PONGAL", "Pongal", "REGIONAL", "IN_SOUTH", moves("01-15", "01-15"), 0, 2, ["#ca8a04", "#15803d", "#ea580c"], ["#713f12", "#14532d"], "pot", "petals", "rangoli", "Happy Pongal", "A harvest of good things."),
  f("REPUBLIC_DAY", "Republic Day", "NATIONAL", "IN", on(1, 26), 0, 0, ["#e8772e", "#138808", "#1d4e9e"], ["#0f2f6b", "#0b5d1e"], "flag", "particles", "waves", "Happy Republic Day", "Proud of what we build together."),
  f("HOLI", "Holi", "NATIONAL", "IN", moves("03-23", "03-11"), 1, 0, ["#db2777", "#7c3aed", "#f59e0b"], ["#86198f", "#be185d"], "powder", "colours", "dots", "Happy Holi", "A day full of colour."),
  f("EID_AL_FITR", "Eid al-Fitr", "NATIONAL", "IN", moves("03-10", "02-27"), 0, 1, ["#0f766e", "#d4af37", "#5eead4"], ["#042f2e", "#115e59"], "crescent", "lights", "stars", "Eid Mubarak", "Peace and joy to you and your family.", { tentative: true }),
  f("BAISAKHI", "Baisakhi", "REGIONAL", "IN_NORTH", moves("04-14"), 0, 0, ["#d97706", "#16a34a", "#e11d48"], ["#78350f", "#166534"], "wheat", "petals", "rays", "Happy Baisakhi", "To a rich harvest."),
  f("EID_AL_ADHA", "Eid al-Adha", "NATIONAL", "IN", moves("05-17", "05-06"), 0, 1, ["#166534", "#b98a2f", "#86efac"], ["#052e16", "#3f3a12"], "crescent", "particles", "rangoli", "Eid Mubarak", "Wishing you peace and togetherness.", { tentative: true }),
  f("INDEPENDENCE_DAY", "Independence Day", "NATIONAL", "IN", on(8, 15), 0, 0, ["#e8772e", "#138808", "#1d4e9e"], ["#0b5d1e", "#0f2f6b"], "wheel", "confetti", "rays", "Happy Independence Day", "Saffron, white and green, with pride."),
  f("RAKSHA_BANDHAN", "Raksha Bandhan", "NATIONAL", "IN", moves("08-17", "08-05"), 0, 0, ["#be123c", "#d97706", "#f472b6"], ["#831843", "#9a3412"], "thread", "petals", "rangoli", "Happy Raksha Bandhan", "To the ties that hold us together."),
  f("JANMASHTAMI", "Janmashtami", "NATIONAL", "IN", moves("08-25", "08-13"), 0, 0, ["#1d4ed8", "#eab308", "#14b8a6"], ["#0b1f5c", "#0f766e"], "flute", "particles", "stars", "Happy Janmashtami", "Joy, music and light."),
  f("GANESH_CHATURTHI", "Ganesh Chaturthi", "REGIONAL", "IN_WEST", moves("09-04", "08-23"), 0, 2, ["#dc2626", "#f59e0b", "#fb923c"], ["#7f1d1d", "#b45309"], "modak", "petals", "rangoli", "Happy Ganesh Chaturthi", "May every beginning go well."),
  f("ONAM", "Onam", "REGIONAL", "IN_SOUTH", moves("09-12", "09-01"), 1, 1, ["#ca8a04", "#15803d", "#f97316"], ["#14532d", "#a16207"], "boat", "petals", "rangoli", "Happy Onam", "Flowers at every door."),
  f("NAVRATRI", "Navratri", "NATIONAL", "IN", moves("09-30", "09-19"), 0, 8, ["#c026d3", "#ea580c", "#facc15"], ["#701a75", "#9a3412"], "dandiya", "lights", "rangoli", "Happy Navratri", "Nine nights of dance and light."),
  f("GANDHI_JAYANTI", "Gandhi Jayanti", "NATIONAL", "IN", on(10, 2), 0, 0, ["#8a6d3b", "#138808", "#d6c3a0"], ["#3f3118", "#4d5b2a"], "wheel", "background", "waves", "Gandhi Jayanti", "Truth and simplicity."),
  f("DURGA_PUJA", "Durga Puja", "REGIONAL", "IN_EAST", moves("10-05", "09-24"), 0, 4, ["#b91c1c", "#f59e0b", "#fecaca"], ["#7f1d1d", "#4c0519"], "dhak", "lights", "rangoli", "Happy Durga Puja", "Drums, lights and good company."),
  f("DUSSEHRA", "Dussehra", "NATIONAL", "IN", moves("10-09", "09-27"), 0, 0, ["#d97706", "#b91c1c", "#facc15"], ["#7c2d12", "#450a0a"], "bow", "lights", "rays", "Happy Dussehra", "Good wins in the end."),
  f("DIWALI", "Diwali", "NATIONAL", "IN", moves("10-29", "10-17"), 2, 1, ["#f59e0b", "#be185d", "#fde68a"], ["#2a0a3d", "#7a1f3d"], "diya", "lanterns", "rangoli", "Happy Diwali", "Light, warmth and prosperity."),
  f("CHHATH_PUJA", "Chhath Puja", "REGIONAL", "IN_EAST", moves("11-04", "10-23"), 0, 1, ["#ea580c", "#0e7490", "#fbbf24"], ["#7c2d12", "#164e63"], "sun", "background", "waves", "Happy Chhath Puja", "To the rising and the setting sun."),
  f("GURU_NANAK", "Guru Nanak Jayanti", "NATIONAL", "IN", moves("11-14", "11-02"), 0, 0, ["#d97706", "#1d4ed8", "#fde68a"], ["#1e3a8a", "#92400e"], "lamp", "lights", "stars", "Happy Gurpurab", "Service, honesty and sharing."),
];
export const festival = (key: string | null | undefined) => FESTIVALS.find((x) => x.key === key);

const pad = (n: number) => String(n).padStart(2, "0");
export const isDay = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(+new Date(`${v}T00:00:00Z`)) && new Date(`${v}T00:00:00Z`).toISOString().slice(0, 10) === v;
/** The day of a festival in a year, or null when it has to be entered. */
export function festivalDate(rule: FestivalRule, year: number): string | null {
  if ("on" in rule) { const v = `${year}-${pad(rule.on[0])}-${pad(rule.on[1])}`; return isDay(v) ? v : null; }
  if ("nth" in rule) { const [m, wd, n] = rule.nth; const first = new Date(Date.UTC(year, m - 1, 1)).getUTCDay(); return `${year}-${pad(m)}-${pad(1 + ((wd - first + 7) % 7) + (n - 1) * 7)}`; }
  return rule.dates[String(year)] ?? null;
}
export const addDay = (day: string, n: number) => new Date(+new Date(`${day}T00:00:00Z`) + n * 86400_000).toISOString().slice(0, 10);

/** An event as the organisation set it up. Library events carry their key; own events carry everything themselves. */
export interface OrgEvent {
  id: string; key: string | null; name: string; category: EventCategory; region: string; enabled: boolean; annual: boolean;
  /** Dates the organisation entered, by year. They win over the library. */
  dates: Record<string, string>; before: number; after: number; startTime: string; endTime: string; priority: number; effect: string; animation: boolean; look: FestivalLook;
}
export interface Occurrence { event: OrgEvent; year: number; day: string; start: Date; end: Date; source: "library" | "entered" }
const HM = /^([01]\d|2[0-3]):[0-5]\d$/;
const at = (day: string, time: string, tz: string) => { const [h, m] = (HM.test(time) ? time : "00:00").split(":").map(Number); return zonedTime(day, h, m, tz); };
/** When an event runs in a year. The end time counts on the last day; 00:00 means until midnight. */
export function occurrence(e: OrgEvent, year: number, tz: string): Occurrence | null {
  const lib = e.key ? festival(e.key) : undefined; let day = isDay(e.dates[String(year)]) ? e.dates[String(year)] : null; const source = day ? "entered" as const : "library" as const;
  if (!day && lib) day = festivalDate(lib.rule, year);
  // An own event that comes back every year keeps its day and month.
  if (!day && !lib && e.annual) { const last = Object.keys(e.dates).filter((y) => Number(y) < year && isDay(e.dates[y])).sort().pop(); if (last) { const md = e.dates[last].slice(4), v = `${year}${md}`; day = isDay(v) ? v : md === "-02-29" ? `${year}-02-28` : null; } }
  if (!day) return null;
  const last = addDay(day, e.after); const start = at(addDay(day, -e.before), e.startTime, tz); const end = !HM.test(e.endTime) || e.endTime === "00:00" ? at(addDay(last, 1), "00:00", tz) : at(last, e.endTime, tz);
  return end > start ? { event: e, year, day, start, end, source } : null;
}
export function occurrences(events: OrgEvent[], from: Date, to: Date, tz: string): Occurrence[] {
  const out: Occurrence[] = []; const y1 = Number(localParts(from, tz).date.slice(0, 4)) - 1, y2 = Number(localParts(to, tz).date.slice(0, 4)) + 1;
  for (const e of events) for (let y = y1; y <= y2; y++) { const o = occurrence(e, y, tz); if (o && o.end > from && o.start < to) out.push(o); }
  return out.sort((a, b) => +a.start - +b.start || b.event.priority - a.event.priority);
}
/** The one event that is shown at a moment. Two are never mixed: the higher priority wins, then the one that started later. */
export function activeOccurrence(events: OrgEvent[], now: Date, tz: string): Occurrence | null {
  return occurrences(events.filter((e) => e.enabled), new Date(+now - 1), new Date(+now + 1), tz).filter((o) => o.start <= now && o.end > now).sort((a, b) => b.event.priority - a.event.priority || +b.start - +a.start || a.event.id.localeCompare(b.event.id))[0] ?? null;
}
/** The next moment something starts or ends, so that open pages know when to look again. */
export function nextChange(events: OrgEvent[], now: Date, tz: string): Date | null {
  const times = occurrences(events.filter((e) => e.enabled), now, new Date(+now + 400 * 86400_000), tz).flatMap((o) => [o.start, o.end]).filter((d) => d > now).map(Number);
  return times.length ? new Date(Math.min(...times)) : null;
}
export interface EventClash { a: Occurrence; b: Occurrence; winner: string | null }
/** Enabled events that overlap. With equal priority nobody clearly wins, which should be decided by a person. */
export function eventClashes(events: OrgEvent[], from: Date, to: Date, tz: string): EventClash[] {
  const list = occurrences(events.filter((e) => e.enabled), from, to, tz); const out: EventClash[] = [];
  for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) { const a = list[i], b = list[j]; if (b.start >= a.end) continue; if (a.event.id === b.event.id) continue; const d = a.event.priority - b.event.priority; out.push({ a, b, winner: d ? (d > 0 ? a : b).event.id : null }); }
  return out;
}

export function cleanLook(input: unknown, other: FestivalLook): FestivalLook {
  const i = (input ?? {}) as Partial<FestivalLook>; const c = Array.isArray(i.colors) ? i.colors : [], s = Array.isArray(i.stage) ? i.stage : []; const text = (v: unknown, d: string, n: number) => (typeof v === "string" && v.trim() ? v.trim().slice(0, n) : d);
  return { colors: [0, 1, 2].map((n) => (isHex(c[n]) ? c[n] : other.colors[n])) as FestivalLook["colors"], stage: [0, 1].map((n) => (isHex(s[n]) ? s[n] : other.stage[n])) as FestivalLook["stage"], art: typeof i.art === "string" ? i.art : other.art, effect: typeof i.effect === "string" ? i.effect : other.effect, pattern: typeof i.pattern === "string" ? i.pattern : other.pattern, greeting: text(i.greeting, other.greeting, 80), line: text(i.line, other.line, 160) };
}
export const OWN_EVENT_LOOK: FestivalLook = { colors: ["#4f46e5", "#db2777", "#f59e0b"], stage: ["#1e1b4b", "#701a75"], art: "cake", effect: "confetti", pattern: "stars", greeting: "Let us celebrate", line: "A special day for all of us." };
/** The variables a festival puts over a theme. Working pages only get the menu; `full` is for the start page and dashboards. */
export function festivalVars(look: FestivalLook, dark: boolean): Record<string, string> {
  const [a, b, c] = look.colors, [s1, s2] = look.stage; const s = underWhite(s1, 8), e = underWhite(s2, 6);
  return { "--fest-1": a, "--fest-2": b, "--fest-3": c, "--fest-s1": s, "--fest-s2": e, "--sidebar-bg": `linear-gradient(190deg, ${s}, ${e})`, "--sidebar-solid": s, "--sidebar-ink": "#ffffff", "--menu-active": mixHex(a, "#ffffff", 0.25), "--hero-1": s, "--hero-2": e, "--fest-wash": `${a}${dark ? "26" : "1f"}` };
}
