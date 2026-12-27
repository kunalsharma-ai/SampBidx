import { NextResponse, type NextRequest } from "next/server";
import { frameHeaders } from "./lib/frameHeaders";

/**
 * Separate Console address. When CONSOLE_HOST is set (for example console.sampbidx.com):
 *  - the Console pages and Console API exist only on that host; elsewhere they answer 404;
 *  - that host serves only the Console (its home opens the Console sign-in).
 * Without CONSOLE_HOST the Console stays at /console/login, which is never linked from the workspace sign-in.
 */
const SHARED = /^\/(_next|brand|art\/|apps\/|site\/|flags|i18n|favicon|apple-touch|android-chrome|api\/)/; // the API checks roles itself

export async function proxy(req: NextRequest) {
  const res = route(req);
  for (const [k, v] of await frameHeaders(req)) res.headers.set(k, v);
  return res;
}

function route(req: NextRequest) {
  const consoleHost = process.env.CONSOLE_HOST?.toLowerCase();
  const path = req.nextUrl.pathname;
  const isConsolePath = path === "/console" || path.startsWith("/console/") || path.startsWith("/api/console") || path.startsWith("/api/auth/console");
  const res = NextResponse.next();
  if (isConsolePath) res.headers.set("X-Robots-Tag", "noindex, nofollow");
  if (!consoleHost) return res;
  const host = (req.headers.get("x-forwarded-host") ?? req.headers.get("host") ?? "").split(":")[0].toLowerCase();
  const onConsoleHost = host === consoleHost;
  if (isConsolePath && !onConsoleHost) return new NextResponse("Not found", { status: 404 });
  if (onConsoleHost && !isConsolePath && !SHARED.test(path)) {
    if (path === "/" || path === "/login") return NextResponse.redirect(new URL("/console/login", req.url));
    if (path === "/create-password" || path === "/verify" || path === "/forgot-password" || path === "/reset-password" || path === "/activate") return res;
    return new NextResponse("Not found", { status: 404 });
  }
  return res;
}

export const config = { matcher: ["/((?!_next/static|_next/image).*)"] };
