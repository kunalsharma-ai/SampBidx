/**
 * There is no built-in Console Admin email. The first-run setup page records the email the Console Admin
 * chooses, and the Console sign-in accepts only Console Admin accounts (never a workspace account).
 */

export const SESSION_COOKIE = "sbx_session";
/** The Console has its own cookie: signing in to an organisation in the same browser does not end the Console session. */
export const CONSOLE_SESSION_COOKIE = "sbx_console";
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
