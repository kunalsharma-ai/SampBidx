import type { NextRequest } from "next/server";

/**
 * SampConnect is the only other website our pages may show inside themselves, and the only one that may use camera,
 * microphone and screen there (for calls). Its address comes from the Console's settings through the API. When it is
 * unknown nothing is allowed.
 */
const API = process.env.API_URL ?? "http://localhost:4000";
const KEEP_MS = 60_000;
/** Pages without a signed-in person of an organisation: public links, forms and the Console. */
const OUTSIDE = /^\/(console|f|d|p|s|v|w|api)(\/|$)/;
/** Pages where a signed-in person can record the screen with microphone and camera (Capture & Record). The browser asks every time. */
const CAPTURES = /^\/(app|console)(\/|$)/;

/** The public website may play the product videos of its two video services. No other page may. */
const WEBSITE = /^\/($|(features|solutions|how-it-works|product-tour|pricing|faq|help|knowledge-base|updates|contact|about|security|book-a-demo|pages|privacy-policy|terms)(\/|$))/;
const VIDEO = " https://www.youtube-nocookie.com https://player.vimeo.com";

let known: { at: number; origin: Promise<string | null> } | null = null;

async function ask(): Promise<string | null> {
  try {
    const r = await fetch(`${API}/api/public/sampconnect-frame`, { signal: AbortSignal.timeout(3_000), cache: "no-store" });
    const { origin } = (await r.json()) as { origin?: unknown };
    // Only a plain web address goes into a header
    return r.ok && typeof origin === "string" && /^https?:\/\/[a-z0-9.-]+(:\d+)?$/i.test(origin) ? origin : null;
  } catch { return null; }
}

export async function frameHeaders(req: NextRequest): Promise<[string, string][]> {
  const page = (req.headers.get("accept") ?? "").includes("text/html") && !OUTSIDE.test(req.nextUrl.pathname);
  if (page && (!known || Date.now() - known.at > KEEP_MS)) known = { at: Date.now(), origin: ask() };
  const origin = page ? await known!.origin : null;
  // Browsers refuse a frame what the page around it may not use, so "self" has to be listed too. Our own pages ask only for Capture & Record.
  const allow = origin ? `(self "${origin}")` : CAPTURES.test(req.nextUrl.pathname) ? "(self)" : "()";
  return [
    ["Permissions-Policy", `camera=${allow}, microphone=${allow}, display-capture=${origin ? allow : page ? "(self)" : allow}, geolocation=()`],
    ...(page ? [["Content-Security-Policy", `frame-src 'self' blob: data:${origin ? ` ${origin}` : ""}${WEBSITE.test(req.nextUrl.pathname) ? VIDEO : ""}`] as [string, string]] : []),
  ];
}
