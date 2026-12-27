import { formatDateIn, formatDateTimeIn, formatTimeIn, fromZonedInput, zonedInput, type RegionalFormat } from "@sampbidx/core";

/**
 * Regional settings of the organisation (Company Setup > Regional settings). The application shell sets them once the person is
 * known. Until a company saved its settings, and in the Console, times follow the device as before.
 */
let own: RegionalFormat | null = null;
export const setRegional = (r?: RegionalFormat | null) => { own = r ?? null; };
export const regional = () => own;
/** Digits, separators and grouping of the organisation; undefined follows the device. */
export const numLocale = (): string | undefined => own?.numberFormat;
export const fmtNumber = (n: number, o?: Intl.NumberFormatOptions) => n.toLocaleString(numLocale(), o);
/** First day of a week in calendars; 0 is Sunday. */
export const weekStart = (usual: number) => own?.weekStart ?? usual;

const pad = (n: number) => String(n).padStart(2, "0");
/** Value of a date and time field for a moment, on the clock of the organisation. */
export const toField = (d?: string | Date | null) => {
  if (!d) return ""; const x = new Date(d);
  return own ? zonedInput(x, own.timeZone) : `${x.getFullYear()}-${pad(x.getMonth() + 1)}-${pad(x.getDate())}T${pad(x.getHours())}:${pad(x.getMinutes())}`;
};
/** The moment a date and time field means. */
export const fromField = (v: string) => (own ? fromZonedInput(v, own.timeZone) : null) ?? new Date(v);
/** "2026-12-26": the calendar day of a moment. */
export const dayOf = (d: string | Date) => toField(d).slice(0, 10);
export const zoneHint = () => (own ? `Time zone: ${own.timeZone.replace(/_/g, " ")}` : "Your local time");

export const fmtMoney = (v: string | number | null | undefined, currency = "USD") => {
  if (v === null || v === undefined || v === "") return "—";
  const n = Number(v);
  try {
    return new Intl.NumberFormat(numLocale(), { style: "currency", currency, maximumFractionDigits: n >= 100000 ? 0 : 2 }).format(n);
  } catch {
    return `${currency} ${fmtNumber(n)}`;
  }
};
/** A price per unit, with the further decimals it was given with. */
export const fmtRate = (v: string | number, currency = "USD") => { const more = (String(v).split(".")[1] ?? "").replace(/0+$/, "").length; if (more <= 2) return fmtMoney(v, currency); try { return new Intl.NumberFormat(numLocale(), { style: "currency", currency, maximumFractionDigits: Math.min(5, more) }).format(Number(v)); } catch { return `${currency} ${v}`; } };
export const fmtMoneyMap = (m: Record<string, string> | null | undefined) => {
  if (!m) return "—";
  const e = Object.entries(m);
  if (!e.length) return "—";
  return e.map(([c, v]) => fmtMoney(v, c)).join(" · ");
};
/** Dates follow the page language (set from the person's preference); digits stay Latin so figures read the same everywhere. */
export const dateLocale = () => { if (typeof document === "undefined") return undefined; const l = document.documentElement.lang; return !l || l === "en" ? undefined : `${l}-u-nu-latn`; };
/** Days without a time of day are stored as midnight UTC. They stay the same day in every zone. */
const isDay = (d: string | Date) => /^\d{4}-\d\d-\d\d(T00:00(:00(\.0+)?)?Z)?$/.test(typeof d === "string" ? d : d.toISOString());
export const fmtDate = (d?: string | Date | null) => (!d ? "—" : own ? formatDateIn(new Date(d), isDay(d) ? { ...own, timeZone: "UTC" } : own, dateLocale()) : new Date(d).toLocaleDateString(dateLocale(), { day: "numeric", month: "short", year: "numeric" }));
/** Subscription dates are whole UTC days, so they read the same in every time zone and in the e-mails. */
export const fmtDay = (d?: string | Date | null) => (!d ? "—" : own ? formatDateIn(new Date(d), { ...own, timeZone: "UTC" }, dateLocale()) : new Date(d).toLocaleDateString(dateLocale(), { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }));
export const fmtDateTime = (d?: string | Date | null) => (!d ? "—" : own ? formatDateTimeIn(new Date(d), own, dateLocale()) : new Date(d).toLocaleString(dateLocale(), { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }));
export const fmtTime = (d: string | Date) => (own ? formatTimeIn(new Date(d), own) : new Date(d).toLocaleTimeString(dateLocale(), { hour: "2-digit", minute: "2-digit" }));
export const timeAgo = (d?: string | Date | null) => {
  if (!d) return "—";
  const s = (Date.now() - new Date(d).getTime()) / 1000;
  const fut = s < 0;
  const a = Math.abs(s);
  const v = a < 60 ? `${Math.round(a)}s` : a < 3600 ? `${Math.round(a / 60)}m` : a < 86400 ? `${Math.round(a / 3600)}h` : `${Math.round(a / 86400)}d`;
  return fut ? `in ${v}` : `${v} ago`;
};
export const daysUntil = (d?: string | Date | null) => (d ? Math.ceil((new Date(d).getTime() - Date.now()) / 86400000) : null);
export const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(" ");
