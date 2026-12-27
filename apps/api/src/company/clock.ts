import { AsyncLocalStorage } from "node:async_hooks";
import { formatDateIn, formatDateTimeIn, localParts, zoneOffset, type RegionalFormat } from "@sampbidx/core";

/** The regional format of the company a file is being written for. Set around downloads and reports; without it moments are written in UTC. */
export const companyClock = new AsyncLocalStorage<RegionalFormat | null>();
type F = RegionalFormat | null | undefined;
const now = (f: F) => (f === undefined ? companyClock.getStore() : f);
const utc = (d: Date) => d.toISOString().slice(0, 16).replace("T", " ");

/** A moment inside a table. */
export const momentText = (d: Date, f?: F) => { const x = now(f); return x ? formatDateTimeIn(d, x) : utc(d); };
/** A moment on its own, with its time zone. */
export const stamp = (d: Date, f?: F) => { const x = now(f); return x ? `${formatDateTimeIn(d, x)} (${zoneOffset(x.timeZone, d)})` : `${utc(d)} UTC`; };
/** Days are stored as midnight UTC and must not move with the zone; every other moment belongs to the day it has at the company. */
export const isPlainDay = (d: Date) => d.getUTCHours() === 0 && d.getUTCMinutes() === 0 && d.getUTCSeconds() === 0 && d.getUTCMilliseconds() === 0;
export const dayText = (d: Date, f?: F) => { const x = now(f); return x ? formatDateIn(d, isPlainDay(d) ? { ...x, timeZone: "UTC" } : x) : d.toISOString().slice(0, 10); };
/** The same moment for a spreadsheet, whose cells have no time zone: the clock of the company. */
export function sheetDate(d: Date): Date {
  const x = companyClock.getStore(); if (!x || isPlainDay(d)) return d;
  const p = localParts(d, x.timeZone); return new Date(`${p.date}T${String(p.hour).padStart(2, "0")}:${String(p.minute).padStart(2, "0")}:00Z`);
}
/** Today for the name of a file. */
export const fileDay = (d: Date) => { const x = companyClock.getStore(); return x ? localParts(d, x.timeZone).date : d.toISOString().slice(0, 10); };
