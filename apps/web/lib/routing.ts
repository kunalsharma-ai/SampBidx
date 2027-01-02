import type { Level, Me } from "./types";
/** Everyone in an organisation works in the same application; only the Console is separate. */
export const APP = "/app";
export const homeFor = (level: Level) => (level === "console" ? "/console" : APP);
/** Start pages an organisation can choose for a role in Company Setup, with the features that open them. */
const START: Record<string, [string, string[]]> = { home: ["", ["dashboard"]], company: ["/company", ["company_setup"]], "bid-dashboard": ["/dashboards/bids", ["bid_dashboard"]], "vendor-dashboard": ["/dashboards/vendors", ["vendor_dashboard"]], "pm-dashboard": ["/dashboards/projects", ["pm_dashboard"]], bids: ["/bids", ["bids", "rfqs"]], analytics: ["/analytics", ["bi_overview"]], "my-work": ["/tasks", ["rfqs"]] };
/** First page after signing in. A page this person may not open falls back to the usual one. */
export function startFor(me: Pick<Me, "level" | "tenant" | "access">) {
  const home = homeFor(me.level); const s = me.level === "console" ? undefined : START[me.tenant?.startPage ?? "home"];
  return s && s[1].some((k) => me.access?.[k]?.state === "active") ? home + s[0] : home;
}
export const loginFor = (level?: Level) => (level === "console" ? "/console/login" : "/login");

export type Portal = "console" | "app";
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
/** The page to open after signing in, when somebody came with one. */
export function returnTo(path: string | null) {
  if (!path) return;
  if (/^\/app(\/|$)/.test(path)) { try { sessionStorage.setItem(BACK("app"), path); } catch { /* ignore */ } } else rememberTarget(path);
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
