/** Escalation triggers the Super Workspace can configure (spec 68). */
export const ESCALATION_TRIGGERS = {
  APPROVAL_WAITING: { label: "Approval waiting", text: "A bid has waited for approval longer than" },
  RFQ_UNASSIGNED: { label: "RFQ not assigned", text: "A new RFQ has had no assignee for longer than" },
  DEADLINE_NOT_SUBMITTED: { label: "Deadline close, quotation not sent", text: "A bid's deadline is closer than this and the quotation is not sent yet:" },
  CLIENT_NO_REPLY: { label: "No client reply", text: "A sent quotation has had no client reply for longer than" },
  VENDOR_NO_RESPONSE: { label: "No vendor response", text: "A vendor invitation has had no response for longer than" },
} as const;
export type EscalationTrigger = keyof typeof ESCALATION_TRIGGERS;
export const ESCALATION_AUDIENCES = { OWNER: "The person who owns it", MANAGERS: "Bid Manager workspace members", SUPER_ADMINS: "Super Workspace administrators", USERS: "Chosen people" } as const;
export type EscalationAudience = keyof typeof ESCALATION_AUDIENCES;

/** Priority of a notification type. Urgent ones are delivered during quiet hours if the person allows it. */
export function notificationPriority(type: string): "normal" | "high" | "urgent" {
  if (type.startsWith("escalation.")) return type.endsWith(".urgent") ? "urgent" : "high";
  if (/^(security\.|integration\.failed|archive\.failed|backup\.failed)/.test(type)) return "urgent";
  if (/^(approval\.|deadline\.)/.test(type)) return "high";
  return "normal";
}
