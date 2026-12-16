/** Names that are placeholders rather than a person's real name. We greet without a name instead. */
const PLACEHOLDER = /^(platform owner|admin(istrator)?|user|owner|null|undefined|test|unknown|n\/a|-)$/i;

/** First name for the welcome greeting, or null when the stored name is missing or a placeholder. */
export function greetingFirstName(person: { name?: string | null; email?: string | null } | undefined | null): string | null {
  const n = (person?.name ?? "").trim();
  if (!n || PLACEHOLDER.test(n) || n.includes("@") || n.toLowerCase() === (person?.email ?? "").toLowerCase()) return null;
  const f = n.split(/\s+/)[0];
  if (PLACEHOLDER.test(f)) return null;
  return f.length >= 1 && f.length <= 40 ? f : null;
}

/** Greeting for the local hour (0-23): morning 5-11, afternoon 12-16, evening 17-21, otherwise "Welcome back". */
export function greetingWord(hour: number): string {
  if (hour >= 5 && hour < 12) return "Good morning";
  if (hour >= 12 && hour < 17) return "Good afternoon";
  if (hour >= 17 && hour < 22) return "Good evening";
  return "Welcome back";
}

/** Greeting duration in seconds, clamped to the allowed range. */
export function clampGreetingSeconds(v: unknown, fallback = 4): number {
  const n = Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(10, Math.max(1.5, Math.round(n * 2) / 2));
}
