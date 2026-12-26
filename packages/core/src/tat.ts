/**
 * Turnaround time (TAT): how long a bid may take from the moment the client's request arrives until the quotation is submitted.
 *
 * Two clocks exist and never influence each other:
 *  - the client's TAT of the bid, which runs from "received" to "submitted" and does not wait for anybody;
 *  - the response time of each vendor, which runs from "sent" to "answered".
 *
 * Everything is worked out from stored moments, so a clock is right on every screen and after every restart.
 */
import { knownFormat } from "./bidFormats";
import { localParts, zonedTime } from "./scheduling";

export type TatBasis = "elapsed" | "working";
export interface TatMatch {
  /** quantitative, qualitative, mixed, other */
  categories?: string[];
  /** Keys of the service formats, such as cati or ethnography */
  services?: string[];
  industries?: string[];
  /** Words that must appear in the target audience, for example "B2B" */
  audience?: string[];
  minCountries?: number | null;
  clientId?: string | null;
}
export interface TatRule { id: string; name: string; minutes: number; enabled: boolean; basis?: TatBasis | null; match: TatMatch }
export interface TatCalendar { timezone: string; workingDays: number[]; start: string; end: string; holidays: string[] }
export interface TatSettings extends TatCalendar {
  enabled: boolean;
  basis: TatBasis;
  /** From the top: the first rule that fits is used. Rules for one client come before all others. */
  rules: TatRule[];
  /** Used when no rule fits. */
  otherMinutes: number;
  reminders: {
    /** Percent of the time used */
    at: number[];
    /** After the deadline: every so many minutes, so many times */
    overdueEvery: number; overdueTimes: number;
    notifyOwner: boolean; notifyTeam: boolean;
    /** Percent from which Admins and Super Admins are told as well. Null: never. */
    adminsFrom: number | null; superAdminsFrom: number | null;
  };
  /** Minutes a vendor has to answer when a request has no deadline of its own. */
  vendorMinutes: number;
}

const rule = (id: string, name: string, minutes: number, enabled: boolean, match: TatMatch): TatRule => ({ id, name, minutes, enabled, basis: null, match });
export const DEFAULT_TAT: TatSettings = {
  enabled: true, basis: "elapsed", timezone: "Asia/Kolkata", workingDays: [1, 2, 3, 4, 5], start: "09:00", end: "18:00", holidays: [],
  rules: [
    rule("healthcare", "Healthcare", 60, false, { industries: ["Healthcare", "Pharmaceutical"] }),
    rule("b2b", "B2B", 60, false, { audience: ["B2B"] }),
    rule("multi_country", "Multi-country", 60, false, { minCountries: 3 }),
    rule("complex_methods", "Complex Qualitative", 120, true, { categories: ["qualitative", "mixed"], services: ["ethnography", "community", "diary"] }),
    rule("complex_countries", "Complex Qualitative, 3 or more countries", 120, true, { categories: ["qualitative", "mixed"], minCountries: 3 }),
    rule("qualitative", "Qualitative", 60, true, { categories: ["qualitative", "mixed"] }),
    rule("cati", "CATI", 30, false, { services: ["cati"] }),
    rule("quantitative", "Quantitative", 30, true, { categories: ["quantitative"] }),
  ],
  otherMinutes: 60,
  reminders: { at: [50, 75, 90, 100], overdueEvery: 30, overdueTimes: 4, notifyOwner: true, notifyTeam: false, adminsFrom: 90, superAdminsFrom: 100 },
  vendorMinutes: 24 * 60,
};
/** Stored settings with everything that is missing filled in. */
export function tatSettings(stored?: Partial<TatSettings> | null, timezone?: string | null): TatSettings {
  const s = stored ?? {};
  return { ...DEFAULT_TAT, ...(timezone ? { timezone } : {}), ...s, rules: s.rules ?? DEFAULT_TAT.rules, reminders: { ...DEFAULT_TAT.reminders, ...(s.reminders ?? {}) } };
}

// ------------------------------------------------------------------ Which rule
export interface TatFacts { category?: string | null; methodologies?: string[]; countries?: number; industry?: string | null; audience?: string | null; clientId?: string | null }
export const OTHER_RULE = "other";

/** The study type, also for requests that have no bid form yet: read from the methodology or the project category. */
export function tatCategory(f: TatFacts): string | null {
  if (f.category) return f.category;
  for (const m of f.methodologies ?? []) {
    const parts = knownFormat(m)?.parts;
    if (parts) return parts[0];
    if (/\bqual/i.test(m)) return "qualitative";
    if (/\bquant|survey|online/i.test(m)) return "quantitative";
  }
  return null;
}
const has = (hay: string | null | undefined, words: string[]) => { const t = (hay ?? "").toLowerCase(); return words.some((w) => w.trim() && t.includes(w.trim().toLowerCase())); };

export function tatRuleFor(s: TatSettings, f: TatFacts): { id: string; name: string; minutes: number; basis: TatBasis } {
  const category = tatCategory(f);
  const services = (f.methodologies ?? []).map((m) => knownFormat(m)?.key).filter(Boolean) as string[];
  const fits = (r: TatRule) => {
    const m = r.match;
    if (m.clientId && m.clientId !== f.clientId) return false;
    if (m.categories?.length && !(category && m.categories.includes(category))) return false;
    if (m.services?.length && !m.services.some((x) => services.includes(x))) return false;
    if (m.industries?.length && !has(f.industry, m.industries)) return false;
    if (m.audience?.length && !has(f.audience, m.audience)) return false;
    if (m.minCountries && (f.countries ?? 0) < m.minCountries) return false;
    return true;
  };
  const on = s.rules.filter((r) => r.enabled);
  const r = on.find((x) => x.match.clientId && fits(x)) ?? on.find((x) => !x.match.clientId && fits(x));
  return r ? { id: r.id, name: r.name, minutes: r.minutes, basis: r.basis ?? s.basis } : { id: OTHER_RULE, name: "Other", minutes: s.otherMinutes, basis: s.basis };
}

// ------------------------------------------------------------------ Time
const MIN = 60_000;
const hm = (t: string) => { const [h, m] = t.split(":").map(Number); return { h: h || 0, m: m || 0 }; };
const nextDate = (d: string) => new Date(Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10) + 1, 12)).toISOString().slice(0, 10);
const weekday = (d: string) => new Date(`${d}T12:00:00Z`).getUTCDay();
/** A calendar without a single working minute would never end. */
export const calendarWorks = (c: TatCalendar) => c.workingDays.length > 0 && c.start < c.end;

/** Working periods from a moment on, one after the other. An end of 24:00 is midnight. */
function* periods(from: Date, c: TatCalendar): Generator<[number, number]> {
  let date = localParts(from, c.timezone).date;
  const a = hm(c.start), b = hm(c.end);
  for (let i = 0; i < 3700; i++, date = nextDate(date)) {
    if (!c.workingDays.includes(weekday(date)) || c.holidays.includes(date)) continue;
    const s = +zonedTime(date, a.h, a.m, c.timezone);
    const e = b.h >= 24 ? +zonedTime(nextDate(date), 0, 0, c.timezone) : +zonedTime(date, b.h, b.m, c.timezone);
    if (e > +from) yield [Math.max(s, +from), e];
  }
}
/** The moment that lies so many minutes after another one, counting all time or working time only. */
export function addTat(from: Date, minutes: number, basis: TatBasis, c: TatCalendar): Date {
  if (basis === "elapsed" || !calendarWorks(c)) return new Date(+from + minutes * MIN);
  let left = minutes * MIN;
  for (const [s, e] of periods(from, c)) { if (e - s >= left) return new Date(s + left); left -= e - s; }
  return new Date(+from + minutes * MIN);
}
/** Minutes between two moments, never below zero. */
export function tatMinutes(from: Date, to: Date, basis: TatBasis, c: TatCalendar): number {
  if (+to <= +from) return 0;
  if (basis === "elapsed" || !calendarWorks(c)) return (+to - +from) / MIN;
  let sum = 0;
  for (const [s, e] of periods(from, c)) { if (s >= +to) break; sum += Math.min(e, +to) - s; }
  return sum / MIN;
}
interface WorkIndex { from: number; to: number; start: number[]; end: number[]; /** Working time before each period */ sum: number[] }
const indexes = new Map<string, WorkIndex>();
const DAY_MS = 86_400_000, MOST_MS = 3650 * DAY_MS;
/** The same as tatMinutes with working time, for many thousand questions about one calendar: the days are laid out once and then only looked up. */
export function workMinutes(from: Date, to: Date, c: TatCalendar): number {
  const a = +from, b = +to;
  if (b <= a) return 0;
  if (!calendarWorks(c)) return (b - a) / MIN;
  const key = `${c.timezone}|${c.start}|${c.end}|${c.workingDays.join()}|${c.holidays.join()}`; let x = indexes.get(key);
  if (!x || a < x.from || b > x.to) {
    const lo = Math.min(a - 30 * DAY_MS, x?.from ?? Infinity), hi = Math.max(b + 90 * DAY_MS, x?.to ?? -Infinity);
    if (!(hi - lo < MOST_MS)) return tatMinutes(from, to, "working", c);
    x = { from: lo, to: hi, start: [], end: [], sum: [] }; let sum = 0;
    for (const [s, e] of periods(new Date(lo), c)) { if (s >= hi) break; x.start.push(s); x.end.push(e); x.sum.push(sum); sum += e - s; }
    if (indexes.size > 200) indexes.clear(); indexes.set(key, x);
  }
  const { start, end, sum } = x;
  const until = (t: number) => { let l = 0, r = start.length; while (l < r) { const m = (l + r) >> 1; if (start[m] <= t) l = m + 1; else r = m; } return l ? sum[l - 1] + Math.min(t, end[l - 1]) - start[l - 1] : 0; };
  return (until(b) - until(a)) / MIN;
}
/** When this share of the time is used up. */
export const tatMoment = (start: Date, deadline: Date, percent: number, basis: TatBasis, c: TatCalendar) => (percent >= 100 ? deadline : addTat(start, (tatMinutes(start, deadline, basis, c) * percent) / 100, basis, c));

// ------------------------------------------------------------------ State and colour
/** From so many percent on. One set of colours everywhere: green, blue, amber, red, dark red. */
export const TAT_BANDS = { progress: 50, approaching: 75, critical: 90 } as const;
export const TAT_STATES = {
  sufficient: { label: "On track", color: "var(--tat-ok)" }, progressing: { label: "In progress", color: "var(--tat-go)" }, approaching: { label: "Approaching", color: "var(--tat-warn)" },
  critical: { label: "Critical", color: "var(--tat-bad)" }, breached: { label: "Overdue", color: "var(--tat-over)" }, met: { label: "Within TAT", color: "var(--tat-ok)" }, missed: { label: "TAT missed", color: "var(--tat-over)" }, stopped: { label: "Stopped", color: "var(--muted)" },
} as const;
export type TatState = keyof typeof TAT_STATES;
export interface TatTimes { startedAt: Date | string; deadline: Date | string; /** Submitted, or closed without a quotation */ endedAt?: Date | string | null; /** Closed without being submitted */ cancelled?: boolean; basis?: TatBasis | string | null }
export interface TatClock { state: TatState; percent: number; totalMinutes: number; elapsedMinutes: number; /** Below zero once the deadline has passed */ remainingMinutes: number; running: boolean }

export function tatClock(t: TatTimes, c: TatCalendar, now = new Date()): TatClock {
  const start = new Date(t.startedAt), deadline = new Date(t.deadline), end = t.endedAt ? new Date(t.endedAt) : now;
  const basis: TatBasis = t.basis === "working" ? "working" : "elapsed";
  const total = tatMinutes(start, deadline, basis, c), elapsed = tatMinutes(start, end, basis, c);
  const late = +end > +deadline;
  // Overdue time is shown as real time: "2 h late" means two hours on the clock.
  const remaining = late ? -(+end - +deadline) / MIN : total - elapsed;
  const percent = total > 0 ? Math.round((elapsed / total) * 100) : 100;
  const p = late ? Math.max(100, percent) : Math.min(percent, 100);
  const state: TatState = t.endedAt ? (t.cancelled ? "stopped" : late ? "missed" : "met") : late ? "breached" : p >= TAT_BANDS.critical ? "critical" : p >= TAT_BANDS.approaching ? "approaching" : p >= TAT_BANDS.progress ? "progressing" : "sufficient";
  return { state, percent: p, totalMinutes: total, elapsedMinutes: elapsed, remainingMinutes: remaining, running: !t.endedAt };
}

/** "2h 05m", "45m 10s", "3d 4h" */
export function formatMinutes(minutes: number, seconds = false): string {
  const s = Math.max(0, Math.floor(Math.abs(minutes) * 60 + 1e-6)); const d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60), x = s % 60;
  if (d) return h ? `${d}d ${h}h` : `${d}d`;
  if (h) return seconds ? `${h}h ${String(m).padStart(2, "0")}m ${String(x).padStart(2, "0")}s` : m ? `${h}h ${String(m).padStart(2, "0")}m` : `${h}h`;
  return seconds ? `${m}m ${String(x).padStart(2, "0")}s` : `${m}m`;
}

// ------------------------------------------------------------------ Reminders
export interface TatReminder { key: string; at: Date; percent: number }
/** Every reminder of one clock, in order: the shares of the time and the repeats after the deadline. */
export function tatReminders(t: TatTimes, s: TatSettings): TatReminder[] {
  const start = new Date(t.startedAt), deadline = new Date(t.deadline), basis: TatBasis = t.basis === "working" ? "working" : "elapsed";
  const out = [...new Set(s.reminders.at)].filter((p) => p > 0 && p <= 100).sort((a, b) => a - b).map((p) => ({ key: `${p}`, at: tatMoment(start, deadline, p, basis, s), percent: p }));
  if (s.reminders.overdueEvery > 0) for (let i = 1; i <= s.reminders.overdueTimes; i++) out.push({ key: `+${i}`, at: new Date(+deadline + i * s.reminders.overdueEvery * MIN), percent: 101 });
  return out;
}
/** The one reminder to send now. Several that became due together (after a pause) are one message, the latest. */
export function dueReminder(t: TatTimes, s: TatSettings, sent: string[], now = new Date()): { send: TatReminder; covered: string[] } | null {
  const due = tatReminders(t, s).filter((r) => +r.at <= +now);
  const last = due[due.length - 1];
  return !last || sent.includes(last.key) ? null : { send: last, covered: due.map((r) => r.key).filter((k) => !sent.includes(k)) };
}

// ------------------------------------------------------------------ Milestones
export const TAT_MILESTONES = {
  received: "Bid received", reviewed: "Bid reviewed", vendor_prepared: "Vendor requests prepared", vendor_sent: "Vendor requests sent", vendor_costing: "Vendor costing received",
  costing_done: "Internal costing completed", approved: "Bid approved", submitted: "Bid submitted",
} as const;
export type TatMilestone = keyof typeof TAT_MILESTONES;
/** Reached milestones with the minutes each one took since the one before. Steps that were skipped stay empty. */
export function milestoneTimes(at: Partial<Record<TatMilestone, Date | string | null>>) {
  const start = at.received ? +new Date(at.received) : null; let before = start;
  const reached = (Object.keys(TAT_MILESTONES) as TatMilestone[]).filter((k) => at[k]).sort((a, b) => +new Date(at[a]!) - +new Date(at[b]!));
  const took = new Map<TatMilestone, number>();
  for (const k of reached) { const t = +new Date(at[k]!); took.set(k, before === null ? 0 : Math.max(0, (t - before) / MIN)); before = Math.max(before ?? t, t); }
  return (Object.keys(TAT_MILESTONES) as TatMilestone[]).map((k) => ({ key: k, label: TAT_MILESTONES[k], at: at[k] ? new Date(at[k]!) : null, minutes: took.get(k) ?? null, sinceStart: at[k] && start !== null ? (+new Date(at[k]!) - start) / MIN : null }));
}
