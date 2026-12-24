import type { Level } from "./types";
/** Everyone in an organisation works in the same application; only the Console is separate. */
export const APP = "/app";
export const homeFor = (level: Level) => (level === "console" ? "/console" : APP);
export const loginFor = (level?: Level) => (level === "console" ? "/console/login" : "/login");

/** Addresses of the earlier separate workspaces, still found in bookmarks, e-mails and old notifications. */
const EARLIER = /^\/(super|manager|exec|app)(?=\/|$)/;
const MOVED: [RegExp, string][] = [[/^\/workspaces(?=\/|$)/, "/teams"]];

/** Turns a stored link into an address the reader can open. */
export function routeFor(level: string, link: string | null | undefined) {
  if (!link) return null;
  if (link.startsWith("/console")) return level === "console" ? link : null;
  let rest = link.replace(EARLIER, "");
  for (const [from, to] of MOVED) rest = rest.replace(from, to);
  return `${level === "console" ? "/console" : APP}${rest}`;
}

const TARGET = "sbx-after-sign-in";
/** A record link opened while signed out: the record is opened after sign-in, in this tab only. */
export const rememberTarget = (path: string) => { try { sessionStorage.setItem(TARGET, path); } catch { /* ignore */ } };
export const takeTarget = () => {
  try {
    const v = sessionStorage.getItem(TARGET);
    sessionStorage.removeItem(TARGET);
    return v && /^\/(bids|rfqs|clients)\/[\w-]+$/.test(v) ? v : null;
  } catch { return null; }
};
