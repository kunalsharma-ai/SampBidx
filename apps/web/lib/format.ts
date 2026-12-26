export const fmtMoney = (v: string | number | null | undefined, currency = "USD") => {
  if (v === null || v === undefined || v === "") return "—";
  const n = Number(v);
  try {
    return new Intl.NumberFormat(undefined, { style: "currency", currency, maximumFractionDigits: n >= 100000 ? 0 : 2 }).format(n);
  } catch {
    return `${currency} ${n.toLocaleString()}`;
  }
};
export const fmtMoneyMap = (m: Record<string, string> | null | undefined) => {
  if (!m) return "—";
  const e = Object.entries(m);
  if (!e.length) return "—";
  return e.map(([c, v]) => fmtMoney(v, c)).join(" · ");
};
/** Dates follow the page language (set from the person's preference); digits stay Latin so figures read the same everywhere. */
export const dateLocale = () => { if (typeof document === "undefined") return undefined; const l = document.documentElement.lang; return !l || l === "en" ? undefined : `${l}-u-nu-latn`; };
export const fmtDate = (d?: string | Date | null) => (d ? new Date(d).toLocaleDateString(dateLocale(), { day: "numeric", month: "short", year: "numeric" }) : "—");
/** Subscription dates are whole UTC days, so they read the same in every time zone and in the e-mails. */
export const fmtDay = (d?: string | Date | null) => (d ? new Date(d).toLocaleDateString(dateLocale(), { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }) : "—");
export const fmtDateTime = (d?: string | Date | null) => (d ? new Date(d).toLocaleString(dateLocale(), { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "—");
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
