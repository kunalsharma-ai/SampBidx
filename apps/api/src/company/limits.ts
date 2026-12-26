import type { Prisma } from "@prisma/client";
import { limitDef, type LimitKey, type RegionalFormat } from "@sampbidx/core";

const MARK = /sbx_limit:(\w+):(\d+(?:\.\d+)?)/;
const count = (n: number) => n.toLocaleString("en-US");
const TEXT: Partial<Record<LimitKey, (n: number) => string>> = {
  superAdmins: (n) => `Your plan allows ${count(n)} active Super ${n === 1 ? "Admin" : "Admins"} and all places are in use. Change a role or deactivate someone first`,
  admins: (n) => `Your plan allows ${count(n)} active ${n === 1 ? "Admin" : "Admins"} and all places are in use. Change a role or deactivate someone first`,
  storageGb: (n) => `The storage of your plan (${count(n)} GB) is full. Remove files you no longer need`,
  rfqsPerMonth: (n) => `Your plan allows ${count(n)} new requests per month and they are used up. New ones are possible again next month`,
  clients: (n) => `Your plan allows ${count(n)} clients. Archive clients you no longer work with`,
  vendors: (n) => `Your plan allows ${count(n)} vendors. Archive vendors you no longer work with`,
  uploadsPerMonth: (n) => `Your plan allows ${count(n)} uploaded files per month and they are used up. Uploads are possible again next month`,
  reportsPerMonth: (n) => `Your plan allows ${count(n)} reports per month and they are used up. New ones are possible again next month`,
  exportsPerMonth: (n) => `Your plan allows ${count(n)} list downloads per month and they are used up. Downloads are possible again next month`,
};
export const limitText = (key: LimitKey, limit: number) => `${TEXT[key]?.(limit) ?? `The limit of your plan is reached: ${limitDef(key)?.label}`}, or ask the SampBidx team for more in Company Setup.`;

/** The answer to somebody who ran into a limit the database keeps, or null when the error is about something else. */
export function limitRefusal(err: unknown, signedIn = true): { message: string; code: string; limit?: string; most?: number } | null {
  const m = MARK.exec(err instanceof Error ? err.message : "");
  if (!m) return null;
  // Somebody outside, for example a client in the portal, learns nothing about the plan of the company.
  if (!signedIn) return { message: "This company cannot take anything new here at the moment. Please contact them directly.", code: "limit_reached" };
  return { message: limitText(m[1] as LimitKey, Number(m[2])), code: "limit_reached", limit: m[1], most: Number(m[2]) };
}
/** For background work and imports, which keep the reason as text. */
export const reasonOf = (e: unknown) => limitRefusal(e)?.message ?? (e instanceof Error ? e.message : String(e));

/** The time zone the company works in, or null while nobody has chosen one. */
export function companyZone(settings: Prisma.JsonValue | object | null | undefined): string | null {
  const s = (settings ?? {}) as { tat?: { timezone?: string }; scheduling?: { timezone?: string } };
  return s.tat?.timezone ?? s.scheduling?.timezone ?? null;
}
/** Once a company has chosen its time zone in Company Setup there is one zone: changing it for the calendar or for the turnaround time changes both. */
export function followZone(settings: unknown, other: "tat" | "scheduling", timezone: string): object {
  const s = (settings ?? {}) as { regional?: object; tat?: object; scheduling?: object };
  return s.regional && s[other] ? { [other]: { ...s[other], timezone } } : {};
}
/** What every page and every file needs to show dates and numbers. Null until the company has chosen: then each browser decides, as before. */
export function companyFormat(settings: unknown): (RegionalFormat & { currency: string }) | null {
  const s = (settings ?? {}) as { regional?: Partial<RegionalFormat>; defaultCurrency?: string }; const r = s.regional; const timeZone = companyZone(s); if (!r || !timeZone) return null;
  return { timeZone, dateFormat: r.dateFormat ?? "D MMM YYYY", timeFormat: r.timeFormat ?? "24", numberFormat: r.numberFormat ?? "en-US", weekStart: r.weekStart ?? 1, currency: s.defaultCurrency ?? "USD" };
}
