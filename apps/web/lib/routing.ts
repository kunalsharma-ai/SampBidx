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
