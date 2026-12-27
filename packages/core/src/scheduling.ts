/**
 * Bid scheduling rules: working hours, weekends, holidays and time zones, plus recurrence.
 * Times are handled as UTC instants; local wall-clock times are computed with Intl in the given IANA zone.
 */
export interface WorkingRules { timezone: string; workingDays: number[]; startHour: number; endHour: number; holidays: string[] }
export const DEFAULT_RULES: WorkingRules = { timezone: "UTC", workingDays: [1, 2, 3, 4, 5], startHour: 9, endHour: 18, holidays: [] };
export type Recurrence = { every: "day" | "week" | "month"; interval: number; until?: string | null; count?: number | null } | null;

/** Local parts of an instant in a time zone. weekday: 0 = Sunday. */
/** Making a formatter is slow, and calendars ask thousands of times. */
const clocks = new Map<string, Intl.DateTimeFormat>();
export function localParts(d: Date, tz: string) {
  let f = clocks.get(tz);
  if (!f) clocks.set(tz, f = new Intl.DateTimeFormat("en-GB", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", weekday: "short", hourCycle: "h23" }));
  const p = Object.fromEntries(f.formatToParts(d).map((x) => [x.type, x.value]));
  const wd = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(p.weekday);
  return { date: `${p.year}-${p.month}-${p.day}`, hour: Number(p.hour), minute: Number(p.minute), weekday: wd };
}

/** The UTC instant for a wall-clock time in a zone (handles DST by correcting the offset twice). */
export function zonedTime(date: string, hour: number, minute: number, tz: string): Date {
  let guess = new Date(`${date}T${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}:00Z`);
  for (let i = 0; i < 2; i++) {
    const p = localParts(guess, tz);
    const asUtc = Date.UTC(Number(p.date.slice(0, 4)), Number(p.date.slice(5, 7)) - 1, Number(p.date.slice(8, 10)), p.hour, p.minute);
    const want = Date.UTC(Number(date.slice(0, 4)), Number(date.slice(5, 7)) - 1, Number(date.slice(8, 10)), hour, minute);
    guess = new Date(guess.getTime() + (want - asUtc));
  }
  return guess;
}

export function isWorkingTime(d: Date, r: WorkingRules) {
  const p = localParts(d, r.timezone);
  return r.workingDays.includes(p.weekday) && !r.holidays.includes(p.date) && p.hour >= r.startHour && p.hour < r.endHour;
}

/** The first working moment at or after `from` (used for automatic scheduling and when a time falls outside working hours). */
export function nextWorkingSlot(from: Date, r: WorkingRules): Date {
  if (isWorkingTime(from, r)) return from;
  let p = localParts(from, r.timezone);
  let date = p.date;
  if (p.hour < r.startHour && r.workingDays.includes(p.weekday) && !r.holidays.includes(date)) return zonedTime(date, r.startHour, 0, r.timezone);
  for (let i = 0; i < 370; i++) {
    const next = new Date(Date.UTC(Number(date.slice(0, 4)), Number(date.slice(5, 7)) - 1, Number(date.slice(8, 10)) + 1, 12));
    date = next.toISOString().slice(0, 10);
    const wd = next.getUTCDay();
    if (r.workingDays.includes(wd) && !r.holidays.includes(date)) return zonedTime(date, r.startHour, 0, r.timezone);
  }
  return from;
}

export function nextOccurrence(prev: Date, rec: Recurrence, done: number): Date | null {
  if (!rec) return null;
  if (rec.count && done >= rec.count) return null;
  const d = new Date(prev);
  if (rec.every === "day") d.setUTCDate(d.getUTCDate() + rec.interval);
  if (rec.every === "week") d.setUTCDate(d.getUTCDate() + 7 * rec.interval);
  if (rec.every === "month") d.setUTCMonth(d.getUTCMonth() + rec.interval);
  if (rec.until && d > new Date(rec.until)) return null;
  return d;
}
