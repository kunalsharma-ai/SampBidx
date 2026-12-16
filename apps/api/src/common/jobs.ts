/**
 * Background timers (reminders, polling, schedules, backups) run on one API instance only.
 * Set BACKGROUND_JOBS=false on every extra instance when running more than one.
 */
export const backgroundJobs = () => !(process.env.NODE_ENV === "test" || process.env.VITEST) && process.env.BACKGROUND_JOBS !== "false";
