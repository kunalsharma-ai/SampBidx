import type { Level } from "./types";
export const homeFor = (level: Level) => ({ console: "/console", super: "/super", manager: "/manager", executive: "/exec" })[level];
export const loginFor = (level?: Level) => (level === "console" ? "/console/login" : "/login");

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
