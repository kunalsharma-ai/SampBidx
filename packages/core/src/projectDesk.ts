/** Projects as SAMPTREK reports them, reduced to the few states the PM Dashboard shows. SAMPTREK stays the owner of every project. */
export const PROJECT_STATES = { NEW: "Newly created", IN_PROGRESS: "In progress", ON_HOLD: "On hold", AWAITING_ACTION: "Awaiting action", COMPLETED: "Completed", CLOSED: "Closed", CANCELLED: "Cancelled" } as const;
export type ProjectState = keyof typeof PROJECT_STATES;
export const OPEN_PROJECT_STATES: ProjectState[] = ["NEW", "IN_PROGRESS", "ON_HOLD", "AWAITING_ACTION"];
/** Days before the expected completion from which a project counts as close to its deadline */
export const PROJECT_SOON_DAYS = 7;

/** SAMPTREK may use its own words. Unknown ones count as in progress and are still shown as they were sent. */
export function projectState(status: string | null | undefined, o: { closed?: boolean; progress?: number | null } = {}): ProjectState {
  const s = (status ?? "").toLowerCase().replace(/[^a-z]+/g, " ").trim();
  if (/cancel|terminated|dropped/.test(s)) return "CANCELLED";
  if (o.closed || /^closed|closure done|archived|invoiced|paid/.test(s)) return "CLOSED";
  if (/complete|delivered|finished|done/.test(s) && !/incomplete|not complete/.test(s)) return "COMPLETED";
  if (/hold|paused|suspended/.test(s)) return "ON_HOLD";
  if (/await|waiting|pending|blocked|action/.test(s)) return "AWAITING_ACTION";
  if (/new|created|not started|planned|draft|open$/.test(s) || !s) return (o.progress ?? 0) > 0 ? "IN_PROGRESS" : "NEW";
  return "IN_PROGRESS";
}
export function projectDeadline(p: { state: string; expectedCompletion?: Date | string | null }, now = new Date()): "overdue" | "soon" | "ok" | "none" {
  if (!p.expectedCompletion || !OPEN_PROJECT_STATES.includes(p.state as ProjectState)) return "none";
  // A date without a time means the whole day.
  const end = +new Date(p.expectedCompletion) + 86400_000;
  return end < +now ? "overdue" : end - +now < PROJECT_SOON_DAYS * 86400_000 ? "soon" : "ok";
}
