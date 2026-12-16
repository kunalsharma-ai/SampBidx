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
