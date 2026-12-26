import { HttpException, HttpStatus } from "@nestjs/common";

/**
 * Small in-memory sliding-window limiter for public sign-in and sign-up endpoints.
 * Per API instance; the database-backed limits in the OTP service apply across instances.
 */
const buckets = new Map<string, number[]>();

/** Counts one attempt. The answer is a function that takes it back, for limits that should count failures only. */
export function rateLimit(key: string, max: number, windowMs: number, message = "Too many attempts. Please wait a few minutes and try again."): () => void {
  // Automated test suites sign in hundreds of times from one address; they switch limits on where they test them.
  if (process.env.NODE_ENV === "test" && process.env.TEST_RATE_LIMITS !== "on") return () => undefined;
  const now = Date.now();
  const hits = (buckets.get(key) ?? []).filter((t) => now - t < windowMs);
  if (hits.length >= max) {
    buckets.set(key, hits);
    const retry = Math.ceil((windowMs - (now - hits[0])) / 1000);
    throw new HttpException({ message, retryAfterSeconds: retry }, HttpStatus.TOO_MANY_REQUESTS);
  }
  hits.push(now);
  buckets.set(key, hits);
  if (buckets.size > 50_000) for (const [k, v] of buckets) if (!v.some((t) => now - t < windowMs)) buckets.delete(k);
  return () => { const l = buckets.get(key); const i = l?.lastIndexOf(now) ?? -1; if (l && i >= 0) l.splice(i, 1); };
}

/** Tests reset limits between scenarios. */
export const resetRateLimits = () => buckets.clear();
