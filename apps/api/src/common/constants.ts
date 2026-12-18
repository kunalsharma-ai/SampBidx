/**
 * The Super Console accepts exactly these sign-in names (Kunal's requirement).
 * Changing this list needs a code change and review, not an environment edit.
 */
export const SUPER_CONSOLE_LOGINS = ["bids@frequentresearch.com"] as const;
export const OWNER_LOGIN = SUPER_CONSOLE_LOGINS[0];

export const SESSION_COOKIE = "sbx_session";
export const SESSION_TTL_HOURS = 12;
export const TEMP_PASSWORD_TTL_HOURS = 72;
export const MAX_FAILED_LOGINS = 5;
export const LOCKOUT_MINUTES = 15;
/** Console sessions are shorter and end after a period without activity. */
export const CONSOLE_SESSION_HOURS = Number(process.env.CONSOLE_SESSION_HOURS ?? 8);
export const CONSOLE_IDLE_MINUTES = Number(process.env.CONSOLE_IDLE_MINUTES ?? 30);
/** Remember Me on the Console sign-in: the session survives closing the browser for this many days (two-step still required). */
export const CONSOLE_REMEMBER_DAYS = Number(process.env.CONSOLE_REMEMBER_DAYS ?? 7);
/** First-run Console Admin setup code. */
export const SETUP_CODE_TTL_HOURS = 24;
export const SETUP_CODE_MAX_ATTEMPTS = 10;
