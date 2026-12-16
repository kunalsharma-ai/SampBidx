import { HttpException, HttpStatus } from "@nestjs/common";

/**
 * Small in-memory sliding-window limiter for public sign-in and sign-up endpoints.
 * Per API instance; the database-backed limits in the OTP service apply across instances.
 */
const buckets = new Map<string, number[]>();

export function rateLimit(key: string, max: number, windowMs: number, message = "Too many attempts. Please wait a few minutes and try again.") {
  // Automated test suites sign in hundreds of times from one address; they switch limits on where they test them.
  if (process.env.NODE_ENV === "test" && process.env.TEST_RATE_LIMITS !== "on") return;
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
}

/** Tests reset limits between scenarios. */
export const resetRateLimits = () => buckets.clear();
