export class ApiError extends Error {
  constructor(public status: number, message: string, public body: Record<string, unknown> = {}) {
    super(message);
  }
  get fields(): { path: string; message: string }[] {
    return (this.body.fields as { path: string; message: string }[]) ?? [];
  }
  get problems(): string[] {
    return (this.body.problems as string[]) ?? [];
  }
}

/** Raised when the server answers that the subscription locked, so the open page shows the expiry card at once. */
export const LOCKED_EVENT = "sbx:subscription-locked";
/** Raised when the server no longer knows the session, so the person is asked to sign in again instead of working on a dead page. */
export const ENDED_EVENT = "sbx:session-ended";

/** The same for the workspace of a client or vendor, which has a sign-in of its own. */
export const EXT_ENDED_EVENT = "sbx:workspace-session-ended";

/** The Console and the application keep separate sign-ins in one browser. This tells the server which of the two a page belongs to. */
export function portalHere(): "console" | "app" {
  if (typeof window === "undefined") return "app";
  const { pathname, search } = window.location;
  return /^\/console(\/|$)/.test(pathname) || /[?&](console=1|ws=console)(&|$)/.test(search) ? "console" : "app";
}

export async function api<T = unknown>(path: string, opts: { method?: string; body?: unknown; /** Give up after this many milliseconds */ timeout?: number; /** The request finishes even when the page is left. Only for small ones: the browser allows 64 KB */ keepalive?: boolean } = {}): Promise<T> {
  let res: Response, text: string;
  try {
    res = await fetch(`/api${path}`, {
      method: opts.method ?? "GET",
      credentials: "same-origin",
      headers: { "content-type": "application/json", "x-sbx-csrf": "1", "x-sbx-portal": portalHere() },
      signal: opts.timeout ? AbortSignal.timeout(opts.timeout) : undefined,
      keepalive: opts.keepalive,
      body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
    });
    text = await res.text();
  } catch (e) {
    if ((e as Error)?.name === "TimeoutError") throw new ApiError(0, "The server is taking too long to answer. Please try again.");
    // What the person typed stays on the screen, so they can simply try again.
    throw new ApiError(0, opts.method && opts.method !== "GET" ? "The connection was interrupted. Check whether your change was saved before you try again." : "The connection was interrupted. Check your network and try again.");
  }
  let data;
  try { data = text ? JSON.parse(text) : {}; } catch { data = { message: res.ok ? "The server sent an unreadable answer" : "The server is not reachable right now. Try again in a moment." }; if (res.ok) throw new ApiError(502, data.message); }
  if (res.status === 402 && typeof window !== "undefined") window.dispatchEvent(new Event(LOCKED_EVENT));
  if (res.status === 401 && path.startsWith("/ext/") && typeof window !== "undefined") window.dispatchEvent(new Event(EXT_ENDED_EVENT));
  if (res.status === 401 && !/^\/(auth|ext)\//.test(path) && typeof window !== "undefined") window.dispatchEvent(new Event(ENDED_EVENT));
  if (!res.ok) throw new ApiError(res.status, (Array.isArray(data.message) ? data.message.join(", ") : data.message) ?? res.statusText, data);
  return data as T;
}

export const post = <T = unknown>(path: string, body: unknown = {}) => api<T>(path, { method: "POST", body });
export const put = <T = unknown>(path: string, body: unknown = {}) => api<T>(path, { method: "PUT", body });
export const patch = <T = unknown>(path: string, body: unknown = {}) => api<T>(path, { method: "PATCH", body });

export const fetcher = (path: string) => api(path);
export const del = <T = unknown>(path: string) => api<T>(path, { method: "DELETE" });
