import type { BidStatus } from "./lifecycle";

/**
 * The 360° dashboard of one bid: which steps it went through and what its e-mails really did.
 * Everything here reads recorded facts. A step nobody recorded is never shown as done.
 */

/** Parts of the dashboard. Each is a feature of its own, so the Console, an organisation, a role and a person can switch it. */
export const BID360_PARTS = {
  spec: "bid_360_spec", commercial: "bid_360_commercial", email: "bid_360_email", team: "bid_360_team", ownership: "bid_360_ownership", progress: "bid_360_progress",
  activity: "bid_360_activity", documents: "bid_360_documents", followups: "bid_360_followups", outcome: "bid_360_outcome", actions: "bid_360_actions", summary: "bid_360_summary",
} as const;
export type Bid360Part = keyof typeof BID360_PARTS;
export const BID360_FEATURES = ["bid_360", ...Object.values(BID360_PARTS)];

export const JOURNEY = [
  ["received", "RFQ received"], ["created", "Bid created"], ["assigned", "Bid assigned"], ["specs", "Specifications reviewed"], ["feasibility", "Feasibility checked"],
  ["prepared", "Quotation prepared"], ["review", "Internal review"], ["approved", "Quotation approved"], ["sent", "Quotation sent"], ["followup", "Client follow-up"],
  ["response", "Client response received"], ["negotiation", "Negotiation or revision"], ["outcome", "Won, lost, on hold or cancelled"],
] as const;
export type JourneyKey = (typeof JOURNEY)[number][0];
export type StepState = "done" | "active" | "pending" | "delayed" | "skipped";
export const STEP_STATE_LABEL: Record<StepState, string> = { done: "Completed", active: "Active", pending: "Pending", delayed: "Delayed", skipped: "Skipped" };

export type When = Date | string;
/** One recorded event. `by` is a user id, `byName` a name for records that keep only that. */
export interface Mark { at: When; by?: string | null; byName?: string | null; note?: string | null; files?: number }
export interface JourneyFacts {
  status: BidStatus | string;
  /** Finished steps, as recorded */
  done: Partial<Record<JourneyKey, Mark | null>>;
  /** Steps that were started, such as a quotation waiting for its approval */
  started?: Partial<Record<JourneyKey, Mark | null>>;
  /** How often a step was finished, when more than once */
  times?: Partial<Record<JourneyKey, number>>;
  /** When a step should be finished. Every step up to "sent" shares the deadline of the quotation. */
  due?: Partial<Record<JourneyKey, When | null>>;
}
export interface JourneyStep { key: JourneyKey; label: string; state: StepState; at: When | null; by: string | null; byName: string | null; note: string | null; files: number; times: number; /** Minutes since the step before */ minutes: number | null; due: When | null; /** Finished after its deadline */ late: boolean }

const OVER = ["won", "partially_won", "converted_to_project", "lost", "cancelled", "no_bid"];
export const isDecided = (status: string) => OVER.includes(status);
const OUTCOME_NAME: Record<string, string> = { won: "Won", partially_won: "Partially won", converted_to_project: "Won", lost: "Lost", cancelled: "Cancelled", no_bid: "No bid", on_hold: "On hold" };

/**
 * The steps of a bid from recorded events. A step without a record is "skipped" when a later one is finished or the bid is
 * decided; the first open step is "active", or "delayed" once its deadline has passed.
 */
export function bidJourney(f: JourneyFacts, now: Date = new Date()): JourneyStep[] {
  const last = JOURNEY.reduce((a, [k], i) => (f.done[k] ? i : a), -1); const closed = isDecided(f.status); let open = false;
  const seen: number[] = [];
  return JOURNEY.map(([key, usual], i) => {
    const m = f.done[key] ?? null, begun = f.started?.[key] ?? null, due = f.due?.[key] ?? null; const passed = !!due && +new Date(due) < +now;
    let state: StepState;
    if (key === "outcome" && f.status === "on_hold") state = "active";
    else if (m) state = "done";
    else if (begun && !closed) state = passed ? "delayed" : "active";
    else if (i < last || closed) state = "skipped";
    else if (!open && f.status !== "on_hold") state = passed ? "delayed" : "active";
    else state = "pending";
    if (state === "active" || state === "delayed") open = true;
    const mark = m ?? begun; let minutes: number | null = null;
    if (m) { const at = +new Date(m.at); const before = seen.filter((x) => x <= at); if (before.length) minutes = Math.round((at - Math.max(...before)) / 60_000); seen.push(at); }
    return { key, label: key === "outcome" ? OUTCOME_NAME[f.status] ?? usual : usual, state, at: mark?.at ?? null, by: mark?.by ?? null, byName: mark?.byName ?? null, note: mark?.note ?? null, files: mark?.files ?? 0, times: f.times?.[key] ?? (m ? 1 : 0), minutes, due, late: !!m && !!due && +new Date(m.at) > +new Date(due) };
  });
}
/** Share of the journey that is behind the bid. Steps that were left out count neither way. */
export function journeyPercent(steps: JourneyStep[]): number {
  const real = steps.filter((s) => s.state !== "skipped"); return real.length ? Math.round((real.filter((s) => s.state === "done").length / real.length) * 100) : 0;
}

// ------------------------------------------------------------------ E-mail, as the mail server reported it
export type MailState = "delivered" | "accepted" | "bounced" | "failed" | "waiting" | "none";
export const MAIL_STATE: Record<MailState, { label: string; text: string; tone: "ok" | "info" | "bad" | "warn" | "neutral" }> = {
  delivered: { label: "Delivered", text: "The mail provider confirmed the delivery.", tone: "ok" },
  accepted: { label: "Sent", text: "The mail server accepted the e-mail. A delivery is only confirmed when the provider reports it.", tone: "info" },
  bounced: { label: "Bounced", text: "The recipient's server returned the e-mail.", tone: "bad" },
  failed: { label: "Not sent", text: "The mail server did not take the e-mail.", tone: "bad" },
  waiting: { label: "Not sent yet", text: "The e-mail waits for the mail server.", tone: "warn" },
  none: { label: "Not sent", text: "No quotation e-mail went out from SampBidX.", tone: "neutral" },
};
/** From the stored result of the mail server. Pressing "Send" alone never makes an e-mail sent. */
export function mailState(m: { status: string; sentAt?: When | null } | null | undefined): MailState {
  if (!m) return "none";
  if (m.status === "DELIVERED") return "delivered"; if (m.status === "BOUNCED") return "bounced";
  if (m.status === "SENT") return m.sentAt ? "accepted" : "waiting";
  if (m.status === "FAILED" || m.status === "CANCELLED") return "failed";
  return "waiting";
}
/** The message left the building: accepted, delivered, or returned later. */
export const wentOut = (m: { status: string; sentAt?: When | null }) => ["accepted", "delivered", "bounced"].includes(mailState(m));

// ------------------------------------------------------------------ Activity
export const ACTIVITY_GROUPS = {
  request: "Request and details", team: "Assignment and team", quotation: "Quotation and prices", approval: "Review and approval", email: "E-mails", followup: "Follow-ups", document: "Documents", client: "Client responses", status: "Status", note: "Notes", tat: "Turnaround time", vendor: "Vendors",
} as const;
export type ActivityGroup = keyof typeof ACTIVITY_GROUPS;
