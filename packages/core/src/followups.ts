/**
 * Follow-up engine rules: intervals, eligibility and reply classification.
 * Reply classification is a transparent keyword rule set (no external AI). Low-confidence results are routed to a person.
 */
import { localParts, nextWorkingSlot, type WorkingRules } from "./scheduling";

export const FOLLOWUP_MODES = ["AUTO", "SEMI", "MANUAL", "REMINDER"] as const;
export type FollowUpMode = (typeof FOLLOWUP_MODES)[number];
export const FOLLOWUP_MODE_LABEL: Record<FollowUpMode, string> = {
  AUTO: "Automatic: send on schedule",
  SEMI: "Semi-automatic: prepare and wait for approval",
  MANUAL: "Manual: remind me, I send",
  REMINDER: "Reminder only: notify the owner",
};
export const FOLLOWUP_TARGETS = ["CLIENT", "VENDOR_INVITE", "PURCHASE_ORDER", "APPROVAL"] as const;
export type FollowUpTarget = (typeof FOLLOWUP_TARGETS)[number];
export const FOLLOWUP_TARGET_LABEL: Record<FollowUpTarget, string> = { CLIENT: "Client quotation", VENDOR_INVITE: "Vendor quotation", PURCHASE_ORDER: "Purchase order acceptance", APPROVAL: "Internal approval" };
export type IntervalUnit = "hours" | "days" | "business_days" | "weeks";
export interface FollowUpStep { after: number; unit: IntervalUnit; subject?: string; body?: string; templateId?: string | null; attachPdf?: boolean; /** The approved price table is shown in the e-mail */ prices?: boolean; /** Design of an e-mail with a price table */ visual?: string }

/** Statuses a client follow-up can run in. Closed, won, cancelled and similar bids are never followed up. */
export const FOLLOWUP_ELIGIBLE_STATUSES = ["quotation_sent", "awaiting_response", "negotiation", "revised"];
export const FOLLOWUP_EXCLUDED_REASON: Record<string, string> = {
  won: "Bid is won", partially_won: "Bid is partially won", lost: "Bid is lost", cancelled: "Bid is cancelled", no_bid: "Marked no-bid", on_hold: "Bid is on hold",
  converted_to_project: "Converted to project", expired: "Quotation expired: use reactivation instead",
};

export const DEFAULT_SEQUENCE: FollowUpStep[] = [
  { after: 3, unit: "business_days", prices: true, subject: "Following up: {{project_name}} ({{bid_ref}})", body: "Dear {{contact_name}},\n\nI hope you are well. I wanted to check whether you had a chance to review our quotation {{bid_ref}} for {{project_name}}.\n\nPlease let me know if you have any questions or would like us to revise anything.\n\nKind regards,\n{{sender_name}}" },
  { after: 5, unit: "business_days", prices: true, subject: "Quotation {{bid_ref}}: any update?", body: "Dear {{contact_name}},\n\nJust a gentle reminder about our quotation {{bid_ref}} for {{project_name}}. We are happy to adjust the scope or timeline if that helps.\n\nKind regards,\n{{sender_name}}" },
  { after: 1, unit: "weeks", prices: true, subject: "Checking in on {{project_name}}", body: "Dear {{contact_name}},\n\nI am checking in once more on {{bid_ref}}. If the project is on hold, just let me know and I will pause these reminders.\n\nKind regards,\n{{sender_name}}" },
];

/** Adds one interval. Business days skip the rule set's non-working days and holidays; the result is moved into working hours. */
export function addInterval(from: Date, after: number, unit: IntervalUnit, rules: WorkingRules): Date {
  let d: Date;
  if (unit === "hours") d = new Date(from.getTime() + after * 3600_000);
  else if (unit === "weeks") d = new Date(from.getTime() + after * 7 * 86400_000);
  else if (unit === "days") d = new Date(from.getTime() + after * 86400_000);
  else {
    d = new Date(from);
    let left = Math.max(0, after);
    let guard = 0;
    while (left > 0 && guard++ < 400) {
      d = new Date(d.getTime() + 86400_000);
      const p = localParts(d, rules.timezone);
      if (rules.workingDays.includes(p.weekday) && !rules.holidays.includes(p.date)) left--;
    }
  }
  return nextWorkingSlot(d, rules);
}

export const REPLY_CLASSES = ["no_response", "under_review", "pricing_objection", "revision_requested", "negotiation", "on_hold", "contact_later", "out_of_office", "award", "rejection", "cancellation", "opt_out", "unclear"] as const;
export type ReplyClass = (typeof REPLY_CLASSES)[number];
export const REPLY_LABEL: Record<ReplyClass, string> = {
  no_response: "No response", under_review: "Under review", pricing_objection: "Pricing objection", revision_requested: "Revision requested", negotiation: "Negotiation",
  on_hold: "On hold", contact_later: "Contact later", out_of_office: "Out of office", award: "Award", rejection: "Rejection", cancellation: "Cancellation", opt_out: "Opt-out", unclear: "Unclear response",
};
/** What the classification suggests. Suggestions are applied only by a person unless the tenant chose automatic status updates. */
export const REPLY_SUGGESTION: Record<ReplyClass, { status?: string; followUp: "pause" | "stop" | "continue" | "snooze" }> = {
  no_response: { followUp: "continue" }, under_review: { status: "awaiting_response", followUp: "pause" }, pricing_objection: { status: "negotiation", followUp: "stop" },
  revision_requested: { status: "revised", followUp: "stop" }, negotiation: { status: "negotiation", followUp: "stop" }, on_hold: { status: "on_hold", followUp: "stop" },
  contact_later: { followUp: "snooze" }, out_of_office: { followUp: "snooze" }, award: { status: "won", followUp: "stop" }, rejection: { status: "lost", followUp: "stop" },
  cancellation: { status: "cancelled", followUp: "stop" }, opt_out: { followUp: "stop" }, unclear: { followUp: "pause" },
};
const RULES: [ReplyClass, RegExp[]][] = [
  ["opt_out", [/\bunsubscribe\b/, /\bstop (e-?mailing|sending|contacting)\b/, /\bremove (me|us) from\b/, /\bdo not contact\b/]],
  ["out_of_office", [/\bout of (the )?office\b/, /\bon (annual |parental |sick )?leave\b/, /\bautomatic reply\b/, /\bauto-?reply\b/, /\blimited access to (my )?e-?mail\b/]],
  ["award", [/\b(we are|we're|happy to|pleased to) (award|confirm|go ahead|proceed)\b/, /\bawarded\b/, /\bgo ahead\b/, /\bapproved (your|the) (quote|quotation|proposal)\b/, /\bpurchase order (is )?(attached|issued)\b/, /\bplease proceed\b/]],
  ["cancellation", [/\b(project|study|rfq|request) (has been|was|is) (cancelled|canceled|dropped|shelved)\b/, /\bno longer (going ahead|proceeding|needed)\b/]],
  ["rejection", [/\b(went|gone|going) with (another|a different) (vendor|supplier|agency|partner)\b/, /\bnot (been )?selected\b/, /\bunsuccessful\b/, /\bdecided not to\b/, /\bwill not be proceeding\b/, /\bawarded (it )?to (another|someone else)\b/]],
  ["on_hold", [/\bon hold\b/, /\bpaused\b/, /\bpostponed\b/, /\bput (it|this) on ice\b/]],
  ["pricing_objection", [/\btoo (high|expensive)\b/, /\bover (our |the )?budget\b/, /\b(price|cost|quote) is (high|higher)\b/, /\bbetter price\b/, /\bcheaper\b/, /\breduce (the )?(price|cost)\b/]],
  ["negotiation", [/\bdiscount\b/, /\bnegotiat/, /\bbest (and final )?(price|offer)\b/, /\bcan you (do|match|meet)\b/, /\btarget (price|cpi)\b/]],
  ["revision_requested", [/\b(revise|revised|revision|update(d)?) (the )?(quote|quotation|proposal|pricing)\b/, /\bchange (the )?(sample|loi|scope|countries)\b/, /\bplease (re-?quote|requote)\b/, /\bnew (n|sample size|loi)\b/]],
  ["contact_later", [/\b(get|come) back to you\b/, /\bnext (week|month|quarter)\b/, /\bfollow up (in|after|later)\b/, /\bcontact (me|us) (later|again)\b/]],
  ["under_review", [/\bunder review\b/, /\breviewing\b/, /\binternal (review|discussion)\b/, /\bwith (the|our) (client|team|stakeholders)\b/, /\bwill (let you know|revert|update you)\b/, /\bstill (deciding|evaluating)\b/]],
];
/** Classifies a reply. confidence is high when exactly one class matched clearly; otherwise the reply goes to human review. */
export function classifyReply(text: string): { label: ReplyClass; confidence: "high" | "low"; matches: ReplyClass[]; needsReview: boolean } {
  const t = ` ${text.toLowerCase().replace(/\s+/g, " ")} `;
  if (!t.trim()) return { label: "unclear", confidence: "low", matches: [], needsReview: true };
  const matches = RULES.filter(([, res]) => res.some((r) => r.test(t))).map(([k]) => k);
  if (!matches.length) return { label: "unclear", confidence: "low", matches, needsReview: true };
  // Opt-out and out-of-office win outright; other conflicts need a person.
  if (matches.includes("opt_out")) return { label: "opt_out", confidence: "high", matches, needsReview: false };
  if (matches.includes("out_of_office")) return { label: "out_of_office", confidence: "high", matches, needsReview: false };
  const decisive = matches.filter((m) => ["award", "rejection", "cancellation"].includes(m));
  if (decisive.length > 1 || (decisive.length === 1 && matches.length > 2)) return { label: decisive[0] ?? matches[0], confidence: "low", matches, needsReview: true };
  const label = matches[0];
  const high = matches.length === 1 || (matches.length === 2 && ["negotiation", "pricing_objection"].every((m) => matches.includes(m as ReplyClass)));
  return { label, confidence: high ? "high" : "low", matches, needsReview: !high || decisive.length > 0 };
}

export const REMARK_KINDS = ["CLIENT_FEEDBACK", "INTERNAL", "MANAGER", "VENDOR", "FOLLOW_UP", "OUTCOME", "HANDOVER"] as const;
export type RemarkKind = (typeof REMARK_KINDS)[number];
export const REMARK_LABEL: Record<RemarkKind, string> = { CLIENT_FEEDBACK: "Client feedback", INTERNAL: "Internal remark", MANAGER: "Admin remark", VENDOR: "Vendor remark", FOLLOW_UP: "Follow-up remark", OUTCOME: "Won/lost remark", HANDOVER: "PM handover remark" };

/** Keeps the new part of an e-mail reply: drops quoted lines and everything after a "wrote:" / "From:" header block or a signature marker. */
export function stripQuotedReply(text: string): string {
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  const out: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    const t = l.trim();
    if (/^>/.test(t)) break;
    if (/^On .{4,200}wrote:\s*$/i.test(t) || (/^On /i.test(t) && /wrote:\s*$/i.test(lines[i + 1] ?? ""))) break;
    if (/^-{2,}\s*Original Message\s*-{2,}/i.test(t) || /^_{5,}$/.test(t)) break;
    if (/^From:\s/i.test(t) && lines.slice(i + 1, i + 5).some((x) => /^(Sent|Date|To|Subject):\s/i.test(x.trim()))) break;
    if (t === "--" || t === "-- ") break;
    out.push(l);
  }
  const s = out.join("\n").trim();
  return s || text.trim();
}

/** Bid references (BID-2026-0001) mentioned in a subject or body. */
export function findBidRefs(text: string): string[] {
  return [...new Set([...text.toUpperCase().matchAll(/\bBID-\d{4}-\d{3,6}\b/g)].map((m) => m[0]))];
}
