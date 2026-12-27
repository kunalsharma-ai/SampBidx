import type { Request, Response } from "express";
import { CONSOLE_SESSION_COOKIE, SESSION_COOKIE } from "./constants";

export type Portal = "console" | "app";
type Req = Pick<Request, "headers"> & { cookies?: Record<string, string | undefined>; originalUrl?: string; url?: string };

/**
 * The Console and the application each have their own session cookie, so signing in to one never ends the other.
 * Which one a request belongs to: the web app says so in a header; addresses, downloads and event streams, which
 * cannot send one, are recognised by their path or by the page they come from. This only chooses between sessions
 * that the browser already holds. What a session may do is decided from its account, never from this.
 */
export function portalOf(req: Req): Portal {
  const h = req.headers["x-sbx-portal"];
  if (h === "console" || h === "app") return h;
  const path = req.originalUrl ?? req.url ?? "";
  if (/^\/api\/(auth\/)?console(\/|\?|$)/.test(path)) return "console";
  try { if (/^\/console(\/|$)/.test(new URL(String(req.headers.referer ?? "")).pathname)) return "console"; } catch { /* no page given */ }
  return "app";
}

const nameOf = (p: Portal) => (p === "console" ? CONSOLE_SESSION_COOKIE : SESSION_COOKIE);

/** The session of this portal, else the only other one there is (also covers sessions from before the cookies were separate). */
export function sessionToken(req: Req): { token: string; cookie: string } | null {
  const own = nameOf(portalOf(req)), other = own === SESSION_COOKIE ? CONSOLE_SESSION_COOKIE : SESSION_COOKIE;
  for (const cookie of [own, other]) { const token = req.cookies?.[cookie]; if (token) return { token, cookie }; }
  return null;
}

/** Remember Me: a persistent cookie for the session's lifetime. Otherwise a browser-session cookie that ends when the browser closes. */
export function setSessionCookie(res: Response, token: string, remember: boolean, maxAgeMs: number, portal: Portal = "app") {
  res.cookie(nameOf(portal), token, { httpOnly: true, sameSite: "lax", secure: process.env.COOKIE_SECURE === "true", path: "/", ...(remember ? { maxAge: maxAgeMs } : {}) });
}
