import type { Level } from "./types";
/** Everyone in an organisation works in the same application; only the Console is separate. */
export const APP = "/app";
export const homeFor = (level: Level) => (level === "console" ? "/console" : APP);
export const loginFor = (level?: Level) => (level === "console" ? "/console/login" : "/login");

type Portal = "console" | "app";
const OPEN = (p: Portal) => `sbx-signed-in-${p}`, BACK = (p: Portal) => `sbx-return-${p}`;
/** Leaves for another page with a full page load. Everything the browser still remembers of the person before (or of being signed out) goes with it. */
export const leaveFor = (href: string) => window.location.replace(href);
export const markSignedIn = (p: Portal, on: boolean) => { try { if (on) localStorage.setItem(OPEN(p), "1"); else { localStorage.removeItem(OPEN(p)); sessionStorage.removeItem(BACK(p)); } } catch { /* private window */ } };
/** The sign-in address for somebody whose session is missing. Says so if there was one, and remembers the page they were on, in this tab only. */
export function signInAgain(p: Portal): string {
  const href = loginFor(p === "console" ? "console" : "super");
  try {
    if (!localStorage.getItem(OPEN(p))) return href;
    localStorage.removeItem(OPEN(p)); sessionStorage.setItem(BACK(p), window.location.pathname);
    return `${href}?ended=1`;
  } catch { return href; }
}
export function takeReturn(p: Portal): string | null {
  try { const v = sessionStorage.getItem(BACK(p)); sessionStorage.removeItem(BACK(p)); return v && (p === "console" ? /^\/console(\/(?!login|setup)[\w-]+)*$/ : /^\/app(\/[\w-]+)*$/).test(v) ? v : null; } catch { return null; }
}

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
